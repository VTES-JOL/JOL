package net.deckserver.rest;

import net.deckserver.JolAdmin;
import net.deckserver.game.GameOutcome;
import net.deckserver.game.enums.GameFormat;
import net.deckserver.game.enums.TournamentStatus;
import net.deckserver.game.enums.TournamentFormat;
import net.deckserver.services.DeckService;
import net.deckserver.services.GameService;
import net.deckserver.services.PlayerService;
import net.deckserver.services.TournamentService;
import net.deckserver.dwr.model.JolGame;
import net.deckserver.storage.json.deck.ExtendedDeck;
import net.deckserver.storage.json.game.CardSimple;
import net.deckserver.storage.json.system.*;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import javax.ws.rs.*;
import javax.ws.rs.core.MediaType;
import javax.ws.rs.core.Response;
import java.io.IOException;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

@Path("/tournament")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class TournamentResource extends BaseResource {

    private static final Logger log = LoggerFactory.getLogger(TournamentResource.class);

    /** Replaces DS.createTournament() */
    @POST
    public boolean createTournament(CreateTournamentRequest body) {
        if (!JolAdmin.isTournamentAdmin(username())) return false;
        try {
            String originalName = body.originalName() != null ? body.originalName() : "";
            boolean isRename = !originalName.isEmpty() && !originalName.equals(body.tourName());

            // Resolve the existing definition: by current name, or by original name when renaming
            TournamentDefinition current = TournamentService.getTournament(body.tourName());
            if (current == null && isRename) {
                current = TournamentService.getTournament(originalName);
            }

            TournamentStatus existingStatus = Optional.ofNullable(current)
                    .map(TournamentDefinition::getStatus)
                    .orElse(TournamentStatus.EDIT);
            String lookupName = (current != null && isRename) ? originalName : body.tourName();
            if (current != null && existingStatus == TournamentStatus.STARTING) {
                GameFormat newFormat = GameFormat.from(body.gameFormat());
                if (!newFormat.equals(current.getDeckFormat())) {
                    TournamentService.clearRegistrations(lookupName);
                }
            }

            Set<TournamentRegistration> existingRegs = current != null
                    ? new HashSet<>(current.getRegistrations())
                    : new HashSet<>();

            TournamentDefinition def = TournamentDefinitionCreator.newTourDef()
                    .withName(body.tourName())
                    .withRegStart(OffsetDateTime.of(LocalDate.parse(body.regStart()), LocalTime.MIDNIGHT, ZoneOffset.UTC))
                    .withRegEnd(OffsetDateTime.of(LocalDate.parse(body.regEnd()), LocalTime.MIDNIGHT, ZoneOffset.UTC))
                    .withPlayStart(OffsetDateTime.of(LocalDate.parse(body.playStart()), LocalTime.MIDNIGHT, ZoneOffset.UTC))
                    .withPlayEnd(OffsetDateTime.of(LocalDate.parse(body.playEnd()), LocalTime.MIDNIGHT, ZoneOffset.UTC))
                    .withTourFormat(TournamentFormat.valueOf(body.tourFormat()))
                    .withDeckFormat(GameFormat.from(body.gameFormat()))
                    .withRules(body.rules())
                    .withStatus(existingStatus)
                    .withSpecRules(body.specRulesCon(), body.specRules())
                    .withNumberOfRounds(Integer.parseInt(body.numberOfRounds()))
                    .withReqId(Boolean.parseBoolean(body.reqId()))
                    .withRegistrations(existingRegs)
                    .getTourDef();

            // Preserve id, rounds and finals from the existing entry so deck file paths and
            // seating data survive both normal saves and renames
            if (current != null) {
                def.setId(current.getId());
                def.setRounds(current.getRounds());
                def.setFinals(current.getFinals());
            }

            // Remove the old entry before inserting under the new name
            if (isRename) {
                TournamentService.removeTournament(originalName);
            }

            TournamentService.createTournament(def);
            return true;
        } catch (Exception e) {
            log.error("Failed to create tournament '{}'", body.tourName(), e);
            return false;
        }
    }

    /** Publish tournament: moves status from EDIT to STARTING */
    @POST
    @Path("{name}/publish")
    public boolean publishTournament(@PathParam("name") String tourName) {
        if (!JolAdmin.isTournamentAdmin(username())) return false;
        try {
            TournamentService.publish(tourName);
            return true;
        } catch (IllegalStateException e) {
            log.warn("Publish refused: {}", e.getMessage());
            return false;
        }
    }

    /** ACTIVE → FINALISING: play has ended, the remaining round tables are timed out and closed. */
    @POST
    @Path("{name}/end-play")
    public Response endPlay(@PathParam("name") String tourName) {
        return adminAction(() -> TournamentService.endPlay(tourName));
    }

    /** FINALISING → FINALS: refused while any round table is still open. */
    @POST
    @Path("{name}/start-finals")
    public Response startFinals(@PathParam("name") String tourName) {
        return adminAction(() -> TournamentService.startFinals(tourName));
    }

    /** Round tables not closed yet. */
    @GET
    @Path("{name}/open-tables")
    public List<String> openTables(@PathParam("name") String tourName) {
        return TournamentService.openRoundGames(tourName);
    }

    /**
     * Runs a tournament-admin action: 403 for anyone else, 204 when done, 400 with the reason when
     * the tournament's status or state does not allow it.
     */
    private Response adminAction(TournamentAction action) {
        if (!JolAdmin.isTournamentAdmin(username())) return Response.status(Response.Status.FORBIDDEN).build();
        try {
            action.run();
            return Response.noContent().build();
        } catch (IllegalStateException | IOException e) {
            return Response.status(Response.Status.BAD_REQUEST).entity(e.getMessage()).type(MediaType.TEXT_PLAIN).build();
        } catch (Exception e) {
            log.error("Tournament admin action failed", e);
            return Response.serverError().entity("Tournament action failed: " + e.getMessage()).type(MediaType.TEXT_PLAIN).build();
        }
    }

    @FunctionalInterface
    private interface TournamentAction {
        void run() throws IOException;
    }

    /** Round summary with live pool data for the read-only active view */
    @GET
    @Path("{name}/round-summary")
    public Map<Integer, Map<Integer, List<PlayerRoundSummary>>> getRoundSummary(@PathParam("name") String tourName) {
        TournamentDefinition def = TournamentService.getTournament(tourName);
        Map<Integer, Map<Integer, List<PlayerRoundSummary>>> result = new HashMap<>();
        if (def.getRounds() == null) return result;
        def.getRounds().forEach((round, tables) -> {
            Map<Integer, List<PlayerRoundSummary>> tableMap = new HashMap<>();
            tables.forEach((table, players) -> {
                String gameName = TournamentService.roundTableName(tourName, round, table);
                JolGame game = null;
                if (GameService.get(gameName) != null) {
                    try { game = GameService.getGameByName(gameName); } catch (Exception ignored) {}
                }
                JolGame finalGame = game;
                boolean open = game != null;
                List<PlayerRoundSummary> summaries = players.stream()
                        .map(tp -> {
                            int pool = 30;
                            float vp = tp.getVp();
                            if (finalGame != null) {
                                try { pool = finalGame.getPool(tp.getName()); } catch (Exception ignored) {}
                                try { vp = (float) finalGame.getVictoryPoints(tp.getName()); } catch (Exception ignored) {}
                            }
                            return new PlayerRoundSummary(tp.getName(), vp, tp.isGw(), open ? pool : 0, open);
                        })
                        .collect(Collectors.toList());
                tableMap.put(table, summaries);
            });
            result.put(round, tableMap);
        });
        return result;
    }

    /** Close a finished table (every player out of pool): records VP/GW on the seating, then ends the game. */
    @POST
    @Path("{name}/round/{round}/table/{table}/close")
    public Response closeTableGame(
            @PathParam("name") String tourName,
            @PathParam("round") int round,
            @PathParam("table") int table) {
        return adminAction(() -> TournamentService.closeTable(tourName, round, table));
    }

    /**
     * FINALISING only: times out a table - survivors get ½ VP and are ousted. The table stays open
     * so a judge can check and correct the scores before it is closed.
     */
    @POST
    @Path("{name}/round/{round}/table/{table}/timeout")
    public Response timeoutTable(
            @PathParam("name") String tourName,
            @PathParam("round") int round,
            @PathParam("table") int table) {
        return adminAction(() -> TournamentService.timeoutTable(tourName, round, table));
    }

    /**
     * Destructively rebuilds a single round/table on an ACTIVE tournament from a small CSV subset
     * (every row must target this exact round/table). Deletes the existing game and its data for
     * that table and replaces just that table's seating - all other rounds/tables are untouched.
     * Irreversible; the admin UI gates this behind a type-to-confirm prompt.
     */
    @POST
    @Path("{name}/round/{round}/table/{table}/recreate")
    public Response recreateTable(
            @PathParam("name") String tourName,
            @PathParam("round") int round,
            @PathParam("table") int table,
            RecreateTableRequest body) {
        if (!JolAdmin.isTournamentAdmin(username())) return Response.status(Response.Status.FORBIDDEN).build();
        try {
            TournamentService.recreateTable(tourName, round, table, body.csvData());
            return Response.noContent().build();
        } catch (IllegalStateException | IOException e) {
            return Response.status(Response.Status.BAD_REQUEST).entity(e.getMessage()).build();
        } catch (Exception e) {
            log.error("Unexpected error recreating table for {} round {} table {}", tourName, round, table, e);
            return Response.serverError().entity("Failed to recreate tournament table").build();
        }
    }

    /** Replaces DS.loadTournamentDetails() */
    @GET
    @Path("{name}/details")
    public TournamentDetails loadTournamentDetails(@PathParam("name") String tourName) {
        return new TournamentDetails(TournamentService.getTournament(tourName));
    }

    /** Replaces DS.getRoundsForTournament() */
    @GET
    @Path("{name}/rounds")
    public Map<Integer, Map<Integer, List<TournamentPlayer>>> getRounds(@PathParam("name") String tourName) {
        return TournamentService.getTournament(tourName).getRounds();
    }

    /** Replaces DS.getRoundsForTournamentCsv() */
    @GET
    @Path("{name}/rounds/csv")
    @Produces(MediaType.TEXT_PLAIN)
    public String getRoundsCsv(@PathParam("name") String tourName) {
        return RoundsDetails.exportPastGamesAsCsv(TournamentService.getTournament(tourName).getRounds());
    }

    /** Replaces DS.getTournamentPlayers() — registered players with decks (used for table creation) */
    @GET
    @Path("{name}/players")
    public List<TournamentRegistration> getTournamentPlayers(@PathParam("name") String tourName) {
        return TournamentService.getRegistrations(tourName).stream()
                .filter(p -> p.getDeck() != null)
                .collect(Collectors.toList());
    }

    /** All registered players regardless of deck status — used for seating assignment */
    @GET
    @Path("{name}/registered")
    public List<TournamentRegistration> getAllRegisteredPlayers(@PathParam("name") String tourName) {
        return new ArrayList<>(TournamentService.getRegistrations(tourName));
    }

    /** Replaces DS.createTournamentTables() */
    @POST
    @Path("{name}/tables")
    public Response createTournamentTables(@PathParam("name") String tourName) {
        if (!JolAdmin.isTournamentAdmin(username())) return Response.status(Response.Status.FORBIDDEN).build();
        try {
            TournamentService.createTournamentTables(tourName);
            return Response.noContent().build();
        } catch (IllegalStateException e) {
            return Response.status(Response.Status.BAD_REQUEST).entity(e.getMessage()).build();
        } catch (Exception e) {
            log.error("Unexpected error creating tournament tables for {}", tourName, e);
            return Response.serverError().entity("Failed to create tournament tables").build();
        }
    }

    /** Replaces DS.saveTables() */
    @PUT
    @Path("{name}/rounds")
    public void saveTables(@PathParam("name") String tourName, Map<Integer, Map<Integer, List<String>>> rounds) {
        if (!JolAdmin.isTournamentAdmin(username())) return;
        Map<Integer, Map<Integer, List<TournamentPlayer>>> config = new HashMap<>();
        rounds.forEach((round, tableMap) -> {
            Map<Integer, List<TournamentPlayer>> tables = new HashMap<>();
            tableMap.forEach((table, players) -> {
                List<TournamentPlayer> playerList = players.stream()
                        .filter(name -> name != null && !name.isEmpty())
                        .map(name -> { TournamentPlayer tp = new TournamentPlayer(); tp.setName(name); return tp; })
                        .collect(Collectors.toList());
                tables.put(table, playerList);
            });
            config.put(round, tables);
        });
        try {
            TournamentService.saveRounds(tourName, config);
        } catch (IllegalStateException e) {
            throw new WebApplicationException(Response.status(Response.Status.BAD_REQUEST).entity(e.getMessage()).type(MediaType.TEXT_PLAIN).build());
        }
    }

    /** Replaces DS.importTables() */
    @POST
    @Path("{name}/rounds/import")
    public Response importTables(@PathParam("name") String tourName, ImportTablesRequest body) {
        if (!JolAdmin.isTournamentAdmin(username())) return Response.status(Response.Status.FORBIDDEN).build();
        try {
            TournamentService.importRoundsFromCsv(tourName, body.csvData());
            return Response.noContent().build();
        } catch (IOException | IllegalStateException e) {
            return Response.status(Response.Status.BAD_REQUEST).entity(e.getMessage()).build();
        } catch (Exception e) {
            log.error("Unexpected error importing tournament tables for {}", tourName, e);
            return Response.serverError().entity("Failed to import tournament tables from CSV").build();
        }
    }

    /** FINALS: starts the final table in the saved seating order. */
    @POST
    @Path("{name}/final")
    public Response createFinalTable(@PathParam("name") String tourName) {
        return adminAction(() -> TournamentService.createFinal(tourName));
    }

    /** FINALS → COMPLETE: records the final's results and winner (ties go to the best seed), then ends it. */
    @POST
    @Path("{name}/final/close")
    public Response closeFinal(@PathParam("name") String tourName) {
        return adminAction(() -> TournamentService.closeFinal(tourName));
    }

    /** Finalists in seed order (best seed first). */
    @GET
    @Path("{name}/seeding")
    public List<String> loadFinalSeeding(@PathParam("name") String tourName) {
        return TournamentService.getTournament(tourName).getFinals().getSeeding();
    }

    /** Seeding, seating, and - once the final is closed - results and winner. */
    @GET
    @Path("{name}/finals")
    public TournamentFinals getFinals(@PathParam("name") String tourName) {
        return TournamentService.getTournament(tourName).getFinals();
    }

    /**
     * The final table as it stands, in seating order: live VP and pool while it is open, and
     * {@code gw} marking who would win if it were closed now (most VP, a tie going to the better seed).
     */
    @GET
    @Path("{name}/final-summary")
    public List<PlayerRoundSummary> getFinalSummary(@PathParam("name") String tourName) {
        TournamentFinals finals = TournamentService.getTournament(tourName).getFinals();
        String gameName = TournamentService.finalTableName(tourName);
        if (GameService.get(gameName) == null) return List.of();
        JolGame game = GameService.getGameByName(gameName);
        List<String> seating = finals.getSeating().isEmpty() ? finals.getSeeding() : finals.getSeating();
        Map<String, Double> vpByPlayer = new LinkedHashMap<>();
        seating.forEach(player -> vpByPlayer.put(player, game.getVictoryPoints(player)));
        String leader = GameOutcome.finalWinner(vpByPlayer, finals.getSeeding()).orElse(null);
        return seating.stream()
                .map(player -> new PlayerRoundSummary(player, vpByPlayer.get(player).floatValue(),
                        player.equals(leader), game.getPool(player), true))
                .toList();
    }

    /** Finalists in seating order, as registrations; the seed order until a seating is saved. */
    @GET
    @Path("{name}/final-seating")
    public List<TournamentRegistration> getFinalSeating(@PathParam("name") String tourName) {
        TournamentFinals finals = TournamentService.getTournament(tourName).getFinals();
        List<String> order = finals.getSeating().isEmpty() ? finals.getSeeding() : finals.getSeating();
        return asRegistrations(tourName, order);
    }

    /** Saves the order the finalists sit at the final table. */
    @PUT
    @Path("{name}/final-seating")
    public Response saveFinalSeating(@PathParam("name") String tourName, List<String> seating) {
        return adminAction(() -> TournamentService.setFinalSeating(tourName, seating));
    }

    /** COMPLETE: writes the archive, then removes the tournament, its decks and any game left over. */
    @POST
    @Path("{name}/cleanup")
    public Response cleanupTournament(@PathParam("name") String tourName) {
        return adminAction(() -> TournamentService.cleanup(tourName));
    }

    /** Replaces DS.joinTournament() */
    @POST
    @Path("{name}/join")
    public Map<String, Object> joinTournament(@PathParam("name") String tourName) {
        String playerName = username();
        String veknId = PlayerService.get(playerName).getVeknId();
        TournamentService.joinTournament(tourName, playerName, veknId);
        return update(playerName);
    }

    /** Replaces DS.leaveTournament() */
    @POST
    @Path("{name}/leave")
    public Map<String, Object> leaveTournament(@PathParam("name") String tourName) {
        String playerName = username();
        TournamentService.leaveTournament(tourName, playerName);
        return update(playerName);
    }

    /** Replaces DS.registerTournamentDeck() */
    @POST
    @Path("{name}/deck")
    public Map<String, Object> registerTournamentDeck(@PathParam("name") String tournament, RegisterDeckRequest body) {
        String playerName = username();
        DeckInfo deckInfo = DeckService.get(playerName, body.deckName());
        ExtendedDeck deck = DeckService.getDeck(deckInfo.getDeckId());
        TournamentService.registerDeck(tournament, playerName, deck);
        return update(playerName);
    }

    /** Replaces DS.resetTables() */
    @DELETE
    @Path("{name}/rounds")
    public Response resetTables(@PathParam("name") String tourName) {
        return adminAction(() -> TournamentService.resetRounds(tourName));
    }

    /** Finalists in seed order, as registrations. */
    @GET
    @Path("{name}/final-players")
    public List<TournamentRegistration> getFinalPlayers(@PathParam("name") String tourName) {
        return asRegistrations(tourName, TournamentService.getTournament(tourName).getFinals().getSeeding());
    }

    /** Saves the finalists in seed order. Once the final has started, only their order can change. */
    @PUT
    @Path("{name}/final-players")
    public Response saveFinal(@PathParam("name") String tourName, List<String> players) {
        return adminAction(() -> TournamentService.setFinalists(tourName, players));
    }

    private List<TournamentRegistration> asRegistrations(String tourName, List<String> players) {
        List<TournamentRegistration> registrations = getTournamentPlayers(tourName);
        return players.stream()
                .map(name -> registrations.stream()
                        .filter(p -> Objects.equals(p.getPlayer(), name))
                        .findFirst()
                        .orElse(null))
                .filter(Objects::nonNull)
                .collect(Collectors.toList());
    }

    /** Replaces DS.getRegDelta() */
    @GET
    @Path("{name}/round-delta")
    public Map<Integer, List<TournamentRegistration>> getRegDelta(@PathParam("name") String tourName,
                                                                   @QueryParam("round") Integer roundNumber) {
        HashMap<Integer, List<TournamentRegistration>> result = new HashMap<>();
        Map<Integer, List<TournamentPlayer>> roundTables = getRounds(tourName).get(roundNumber);
        if (roundTables == null) {
            result.put(roundNumber, new ArrayList<>(getTournamentPlayers(tourName)));
            return result;
        }
        List<TournamentRegistration> tablePlayers = new ArrayList<>();
        roundTables.values().forEach(tps -> tablePlayers.addAll(tps.stream().map(p -> {
            TournamentRegistration tr = new TournamentRegistration();
            tr.setPlayer(p.getName());
            return tr;
        }).collect(Collectors.toSet())));
        List<TournamentRegistration> regPlayers = new ArrayList<>(getTournamentPlayers(tourName));
        regPlayers.removeAll(tablePlayers);
        result.put(roundNumber, regPlayers);
        return result;
    }

    /** Returns registered players not yet placed in the finals seeding (used by DS.getFinalDelta()) */
    @GET
    @Path("{name}/final-delta")
    public List<TournamentRegistration> getFinalDelta(@PathParam("name") String tourName) {
        List<TournamentRegistration> regPlayers = new ArrayList<>(getTournamentPlayers(tourName));
        List<String> seeding = TournamentService.getTournament(tourName).getFinals().getSeeding();
        if (seeding != null) {
            regPlayers.removeIf(r -> seeding.contains(r.getPlayer()));
        }
        return regPlayers;
    }

    /** Replaces DS.loadCrypt() */
    @GET
    @Path("{name}/crypt")
    public List<CardSimple> loadCrypt(@PathParam("name") String tourName, @QueryParam("player") String player) {
        TournamentRegistration reg = TournamentService.getRegistrations(tourName, player)
                .orElseThrow(() -> new WebApplicationException(Response.Status.NOT_FOUND));
        return TournamentService.getRandomCrypt(tourName, reg.getDeck());
    }

    /** Replaces DS.cryptCount() */
    @GET
    @Path("{name}/crypt-count")
    public String cryptCount(@PathParam("name") String tourName, @QueryParam("player") String player) {
        TournamentRegistration reg = TournamentService.getRegistrations(tourName, player)
                .orElseThrow(() -> new WebApplicationException(Response.Status.NOT_FOUND));
        return String.valueOf(TournamentService.getCryptCount(tourName, reg.getDeck()) - 3);
    }

    /** Replaces DS.tournamentAlreadyActive() */
    @GET
    @Path("{name}/status")
    public boolean tournamentAlreadyActive(@PathParam("name") String tourName) {
        return TournamentService.getTournament(tourName).getStatus() == TournamentStatus.ACTIVE;
    }

    /** Replaces DS.gameAlreadyStarted() */
    @GET
    @Path("{name}/game-started")
    public boolean gameAlreadyStarted(@PathParam("name") String tourName) {
        return GameService.get(TournamentService.finalTableName(tourName)) != null;
    }

    /** Replaces DS.getTournamentRounds() */
    @GET
    @Path("{name}/rounds-count")
    public int[] getTournamentRounds(@PathParam("name") String tourName) {
        return IntStream.range(1, TournamentService.getTournament(tourName).getNumberOfRounds() + 1).toArray();
    }

    /**
     * Standings for finalist selection: GW then VP totalled across all rounds, competition-ranked.
     * Tables closed before results were recorded on the tournament are read from game history.
     */
    @GET
    @Path("{name}/standings")
    public List<TournamentStanding> getStandings(@PathParam("name") String tourName) {
        return TournamentService.getStandings(tourName);
    }

    public record CreateTournamentRequest(String tourName, String regStart, String regEnd, String playStart,
                                          String playEnd, String tourFormat, String gameFormat, String[] rules,
                                          String specRulesCon, String[] specRules, String numberOfRounds, String reqId,
                                          String originalName) {}
    public record ImportTablesRequest(String csvData) {}
    public record RecreateTableRequest(String csvData) {}
    public record RegisterDeckRequest(String deckName) {}
    public record PlayerRoundSummary(String name, float vp, boolean gw, int pool, boolean open) {}
}
