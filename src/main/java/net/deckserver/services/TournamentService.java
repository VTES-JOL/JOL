package net.deckserver.services;

import com.fasterxml.jackson.databind.type.CollectionType;
import com.fasterxml.jackson.databind.type.TypeFactory;
import net.deckserver.JolAdmin;
import net.deckserver.dwr.model.JolGame;
import net.deckserver.game.GameOutcome;
import net.deckserver.game.enums.GameFormat;
import net.deckserver.game.enums.GameStatus;
import net.deckserver.game.enums.TournamentFormat;
import net.deckserver.game.enums.TournamentStatus;
import net.deckserver.game.enums.Visibility;
import net.deckserver.storage.json.deck.ExtendedDeck;
import net.deckserver.storage.json.game.CardSimple;
import net.deckserver.storage.json.game.GameData;
import net.deckserver.storage.json.system.*;
import net.deckserver.ws.WebSocketRegistry;
import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;
import org.apache.commons.io.FileUtils;
import org.apache.commons.lang3.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.StringReader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.function.BiFunction;
import java.util.function.Predicate;
import java.util.stream.Collectors;

public class TournamentService extends PersistedService {

    private static final BiFunction<TournamentDefinition, String, Boolean> CONTAINS_PLAYER = (tournament, player) -> tournament.getRegistrations().stream().map(TournamentRegistration::getPlayer).toList().contains(player);
    private static final Predicate<TournamentDefinition> REGISTRATIONS_OPEN = t -> t.getRegistrationStart().isBefore(OffsetDateTime.now()) && t.getRegistrationEnd().isAfter(OffsetDateTime.now());
    private static final Logger logger = LoggerFactory.getLogger(TournamentService.class);
    private static final Path PERSISTENCE_PATH = DataPaths.path("tournaments.json");
    private static final TournamentService INSTANCE = new TournamentService();
    private final Map<String, TournamentDefinition> tournaments = new HashMap<>();

    private TournamentService() {
        super("TournamentService", 10);
        load();
    }

    private static Predicate<TournamentDefinition> statusIn(TournamentStatus... statuses) {
        Set<TournamentStatus> allowed = EnumSet.copyOf(Arrays.asList(statuses));
        return t -> allowed.contains(t.getStatus());
    }

    // --- Game naming ---

    public static String roundTableName(String tournamentName, int round, int table) {
        return String.format("%s: Round %d - Table %d", tournamentName, round, table);
    }

    public static String finalTableName(String tournamentName) {
        return String.format("%s: Final Table", tournamentName);
    }

    // --- Queries ---

    public static List<TournamentMetadata> getOpenTournaments() {
        return INSTANCE.tournaments.values().stream()
                .filter(REGISTRATIONS_OPEN)
                .filter(statusIn(TournamentStatus.STARTING))
                .map(TournamentMetadata::new)
                .toList();
    }

    public static List<TournamentMetadata> getOpenTournaments(String playerName) {
        return INSTANCE.tournaments.values().stream()
                .filter(REGISTRATIONS_OPEN)
                .filter(statusIn(TournamentStatus.STARTING))
                .map(t -> new TournamentMetadata(t, playerName))
                .toList();
    }

    /** Tournaments that still have games in play: their rounds, or their final. */
    public static List<TournamentMetadata> getActiveTournaments() {
        return INSTANCE.tournaments.values().stream()
                .filter(statusIn(TournamentStatus.ACTIVE, TournamentStatus.FINALISING, TournamentStatus.FINALS))
                .map(TournamentMetadata::new)
                .toList();
    }

    public static TournamentMetadata getTournamentReadyToStart(String tourName) {
        return INSTANCE.tournaments.values().stream()
                .filter(statusIn(TournamentStatus.STARTING))
                .filter(t -> t.getName().equals(tourName))
                .map(TournamentMetadata::new)
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("No STARTING tournament found with name: " + tourName));
    }

    public static List<TournamentMetadata> getTournamentsWithStatus(Collection<TournamentStatus> status) {
        return INSTANCE.tournaments.values().stream()
                .filter(t -> status.contains(t.getStatus()))
                .map(TournamentMetadata::new)
                .toList();
    }

    public static PersistedService getInstance() {
        return INSTANCE;
    }

    // --- Registration (STARTING) ---

    public static void joinTournament(String game, String playerName, String vekn) {
        TournamentDefinition def = INSTANCE.tournaments.get(game);
        if (def != null && def.getStatus() == TournamentStatus.STARTING && def.isOpenForRegistration()) {
            TournamentRegistration registration = def.getRegistration(playerName).orElseGet(() -> new TournamentRegistration(playerName, vekn));
            def.getRegistrations().add(registration);
        }
    }

    public static void leaveTournament(String tournament, String playerName) {
        TournamentDefinition def = INSTANCE.tournaments.get(tournament);
        if (def == null || def.getStatus() != TournamentStatus.STARTING || !def.isOpenForRegistration()) {
            return;
        }
        def.getRegistration(playerName).ifPresent(reg -> {
            deleteDeckFile(def, reg.getDeck());
            def.getRegistrations().remove(reg);
        });
    }

    public static void clearRegistrations(String tournamentName) {
        TournamentDefinition def = INSTANCE.tournaments.get(tournamentName);
        if (def == null) return;
        def.getRegistrations().forEach(reg -> deleteDeckFile(def, reg.getDeck()));
        def.getRegistrations().clear();
    }

    private static void deleteDeckFile(TournamentDefinition def, String deckId) {
        if (deckId == null) return;
        Path deckPath = DataPaths.path("tournaments", def.getId(), deckId + ".json");
        try {
            Files.deleteIfExists(deckPath);
        } catch (IOException e) {
            logger.error("Unable to delete deck file {} for tournament {}", deckId, def.getName());
        }
    }

    /** Players seeded into a final that is being prepared or played. */
    public static List<TournamentMetadata> getFinalsInvites(String playerName) {
        return INSTANCE.tournaments.values().stream()
                .filter(statusIn(TournamentStatus.FINALS))
                .filter(t -> t.getFinals().getSeeding().contains(playerName))
                .map(TournamentMetadata::new)
                .toList();
    }

    public static List<TournamentInviteStatus> getRegisteredTournaments(String playerName) {
        return INSTANCE.tournaments.values().stream()
                .filter(REGISTRATIONS_OPEN)
                .filter(t -> CONTAINS_PLAYER.apply(t, playerName))
                .map(t -> new TournamentInviteStatus(t, playerName))
                .toList();
    }

    /**
     * Saves a copy of the player's deck for the tournament. Only allowed while the tournament is
     * {@code STARTING}: once tables exist, changing the registration would no longer match the deck
     * the games were started with. A previously registered deck file is deleted.
     */
    public static void registerDeck(String tournament, String player, ExtendedDeck deck) {
        TournamentDefinition definition = INSTANCE.tournaments.get(tournament);
        if (definition == null || definition.getStatus() != TournamentStatus.STARTING) {
            logger.warn("Ignoring deck registration for {} in tournament {}: not taking registrations", player, tournament);
            return;
        }
        definition.getRegistration(player).ifPresent(reg -> {
            String previousDeck = reg.getDeck();
            String deckId = UUID.randomUUID().toString();
            try {
                Path deckPath = DataPaths.path("tournaments", definition.getId(), deckId + ".json");
                Files.createDirectories(deckPath.getParent());
                objectMapper.writeValue(deckPath.toFile(), deck);
                reg.setDeck(deckId);
                deleteDeckFile(definition, previousDeck);
            } catch (IOException e) {
                logger.error("Unable to save deck {}", deckId, e);
            }
        });
    }

    public static List<TournamentPlayer> getPlayers(String tournament, int round, int table) {
        return INSTANCE.tournaments.get(tournament).getPlayers(round, table);
    }

    public static Optional<TournamentRegistration> getRegistrations(String tournament, String player) {
        return INSTANCE.tournaments.get(tournament).getRegistration(player);
    }

    public static List<TournamentRegistration> getRegistrations(String tournament) {
        return Optional.ofNullable(INSTANCE.tournaments.get(tournament))
                .map(TournamentDefinition::getRegistrations)
                .orElse(new HashSet<>())
                .stream().sorted(Comparator.comparing(TournamentRegistration::getPlayer, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    public static ExtendedDeck getTournamentDeck(String name, String deckId) {
        TournamentDefinition definition = INSTANCE.tournaments.get(name);
        Path deckPath = DataPaths.path("tournaments", definition.getId(), deckId + ".json");
        try {
            return objectMapper.readValue(deckPath.toFile(), ExtendedDeck.class);
        } catch (IOException e) {
            logger.error("Unable to read tournament deck {} {}", name, deckId);
            return null;
        }
    }

    public static List<CardSimple> getRandomCrypt(String tourName, String deck) {
        List<CardSimple> cryptlist = new ArrayList<>();
        getTournamentDeck(tourName, deck).getDeck().getCrypt().getCards().forEach(cardCount -> cryptlist.addAll(Collections.nCopies(cardCount.getCount(), new CardSimple(String.valueOf(cardCount.getId()), cardCount.getName(), null, null))));
        Collections.shuffle(cryptlist);
        return cryptlist.stream().limit(3).collect(Collectors.toList());
    }

    public static int getCryptCount(String tourName, String deck) {
        List<String> cryptlist = new ArrayList<>();
        getTournamentDeck(tourName, deck).getDeck().getCrypt().getCards().forEach(cardCount -> cryptlist.addAll(Collections.nCopies(cardCount.getCount(), String.valueOf(cardCount.getId()))));
        return cryptlist.size();
    }

    // --- Lifecycle ---

    private static TournamentDefinition require(String tournamentName) {
        TournamentDefinition definition = INSTANCE.tournaments.get(tournamentName);
        if (definition == null) {
            throw new IllegalStateException("No tournament found with name: " + tournamentName);
        }
        return definition;
    }

    private static void requireStatus(TournamentDefinition definition, String action, TournamentStatus... allowed) {
        if (!Arrays.asList(allowed).contains(definition.getStatus())) {
            throw new IllegalStateException("Tournament '%s' is %s - cannot %s (requires %s)".formatted(
                    definition.getName(), definition.getStatus(), action,
                    Arrays.stream(allowed).map(Enum::name).collect(Collectors.joining(" or "))));
        }
    }

    /** Moves a tournament to its next status, refusing any move the lifecycle does not allow, and saves straight away. */
    private static void transition(TournamentDefinition definition, TournamentStatus next) {
        TournamentStatus current = definition.getStatus();
        if (!current.canTransitionTo(next)) {
            throw new IllegalStateException("Tournament '%s' cannot move from %s to %s".formatted(definition.getName(), current, next));
        }
        definition.setStatus(next);
        logger.info("Tournament '{}' moved from {} to {}", definition.getName(), current, next);
        INSTANCE.persist();
        WebSocketRegistry.notifyMain();
    }

    /** EDIT → STARTING: players can see the tournament and register. */
    public static void publish(String tournamentName) {
        transition(require(tournamentName), TournamentStatus.STARTING);
    }

    /** ACTIVE → FINALISING: play has ended; the remaining round tables are timed out and closed. */
    public static void endPlay(String tournamentName) {
        transition(require(tournamentName), TournamentStatus.FINALISING);
    }

    /** FINALISING → FINALS, once every round table has been closed. */
    public static void startFinals(String tournamentName) {
        TournamentDefinition definition = require(tournamentName);
        requireStatus(definition, "start the finals", TournamentStatus.FINALISING);
        List<String> open = openRoundGames(tournamentName);
        if (!open.isEmpty()) {
            throw new IllegalStateException("Cannot start the finals for '%s' - %d round table(s) are still open: %s"
                    .formatted(tournamentName, open.size(), String.join(", ", open)));
        }
        transition(definition, TournamentStatus.FINALS);
    }

    /** Names of the tournament's round games that have not been closed yet, sorted. */
    public static List<String> openRoundGames(String tournamentName) {
        String prefix = tournamentName + ": Round ";
        return new ArrayList<>(GameService.getGameNames()).stream()
                .filter(name -> name.startsWith(prefix))
                .sorted()
                .toList();
    }

    /** Every game that still belongs to the tournament: round tables and the final. */
    private static List<String> tournamentGames(String tournamentName) {
        Set<String> names = new TreeSet<>(openRoundGames(tournamentName));
        GameService.getGamesByTournament(tournamentName).forEach(info -> names.add(info.getName()));
        if (GameService.get(finalTableName(tournamentName)) != null) {
            names.add(finalTableName(tournamentName));
        }
        return new ArrayList<>(names);
    }

    // --- Round tables ---

    public static void importRoundsFromCsv(String tourName, String csvData) throws IOException {
        TournamentDefinition tournament = INSTANCE.tournaments.get(tourName);
        if (tournament == null) return;
        requireStatus(tournament, "change the seating", TournamentStatus.EDIT, TournamentStatus.STARTING);

        String cleaned = sanitizeCsvData(csvData);

        CSVFormat format = CSVFormat.DEFAULT.builder()
                .setHeader("Round", "Table", "Player")
                .setSkipHeaderRecord(true)
                .setTrim(true)
                .build();

        Map<Integer, Map<Integer, List<TournamentPlayer>>> rounds = new HashMap<>();
        try (CSVParser parser = CSVParser.parse(new StringReader(cleaned), format)) {
            for (CSVRecord record : parser) {
                int round = parseIntColumn(record, "Round");
                int table = parseIntColumn(record, "Table");
                String playerName = PlayerService.canonicalize(record.get("Player"));
                if (playerName == null || playerName.isEmpty()) continue;

                TournamentPlayer tp = new TournamentPlayer();
                tp.setName(playerName);
                rounds
                    .computeIfAbsent(round, r -> new HashMap<>())
                    .computeIfAbsent(table, t -> new ArrayList<>())
                    .add(tp);
            }
        }

        // Only clear out already-created games once the whole CSV has parsed
        // successfully, so a bad import leaves prior tournament state untouched.
        if (tournament.getStatus() == TournamentStatus.STARTING) {
            clearTournamentGames(tourName);
        }
        tournament.setRounds(rounds);
        INSTANCE.persist();
    }

    /** Replaces the seating while the tournament is still being set up. */
    public static void saveRounds(String tourName, Map<Integer, Map<Integer, List<TournamentPlayer>>> rounds) {
        TournamentDefinition tournament = require(tourName);
        requireStatus(tournament, "change the seating", TournamentStatus.EDIT, TournamentStatus.STARTING);
        tournament.setRounds(rounds);
        INSTANCE.persist();
    }

    public static void resetRounds(String tourName) {
        TournamentDefinition tournament = require(tourName);
        requireStatus(tournament, "change the seating", TournamentStatus.EDIT, TournamentStatus.STARTING);
        tournament.resetRounds();
        INSTANCE.persist();
    }

    private static String sanitizeCsvData(String csvData) {
        String cleaned = StringUtils.stripStart(csvData, "\uFEFF");
        return cleaned
                .replace('\u201C', '"').replace('\u201D', '"')
                .replace('\u2018', '\'').replace('\u2019', '\'');
    }

    private static int parseIntColumn(CSVRecord record, String column) throws IOException {
        String raw = record.get(column);
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            throw new IOException(String.format(
                    "Invalid CSV data at record %d, column '%s': value '%s' is not a valid integer",
                    record.getRecordNumber(), column, raw));
        }
    }

    private static void clearTournamentGames(String tournamentName) {
        List<GameInfo> games = GameService.getGamesByTournament(tournamentName);
        for (GameInfo game : games) {
            GameService.remove(game.getName(), game.getId());
            RegistrationService.clearRegistrations(game.getName());
        }
        if (!games.isEmpty()) {
            logger.info("Cleared {} stale game(s) for tournament '{}' during round re-import", games.size(), tournamentName);
        }
    }

    public static void save() {
        INSTANCE.persist();
    }

    /**
     * Checks every player seated in any round/table against their tournament deck registration,
     * without creating anything. Used to fail fast (and name every affected player at once)
     * before {@link #createTournamentTables} starts creating games.
     * <p>
     * A {@code SINGLE_DECK} tournament uses one registration for the whole event, so a missing
     * deck fails identically in every round - each player is reported once, with no round number.
     * A {@code MULTI_DECK} tournament reports each round separately, since which round is affected
     * is meaningful information for the admin fixing it.
     */
    private static List<String> validateTournamentPlayerDecks(TournamentMetadata tournament) {
        String tournamentName = tournament.getName();
        boolean singleDeck = isSingleDeck(tournamentName);

        List<String> issues = new ArrayList<>();
        Set<String> checked = new LinkedHashSet<>();
        for (int round = 1; round <= tournament.getNumberOfRounds(); round++) {
            for (int table = 1; table <= tournament.getNumberOfTables(); table++) {
                List<TournamentPlayer> players = getPlayers(tournamentName, round, table);
                if (players == null) continue;
                int currentRound = round;
                for (TournamentPlayer player : players) {
                    String playerName = player.getName();
                    String dedupeKey = singleDeck ? playerName : currentRound + ":" + playerName;
                    if (!checked.add(dedupeKey)) continue;

                    describePlayerDeckIssue(tournamentName, playerName).ifPresent(reason -> issues.add(
                            singleDeck
                                    ? "%s (%s)".formatted(playerName, reason)
                                    : "Round %d: %s (%s)".formatted(currentRound, playerName, reason)));
                }
            }
        }
        return issues;
    }

    private static boolean isSingleDeck(String tournamentName) {
        TournamentDefinition definition = INSTANCE.tournaments.get(tournamentName);
        return definition == null || definition.getFormat() == TournamentFormat.SINGLE_DECK;
    }

    private static Optional<String> describePlayerDeckIssue(String tournamentName, String playerName) {
        Optional<TournamentRegistration> registration = getRegistrations(tournamentName, playerName);
        if (registration.isEmpty()) {
            return Optional.of("no registration found");
        }

        String deckId = registration.get().getDeck();
        if (deckId == null || deckId.isBlank()) {
            return Optional.of("no deck selected");
        }

        ExtendedDeck deck = getTournamentDeck(tournamentName, deckId);
        if (deck == null) {
            return Optional.of("deck file '%s' missing or unreadable".formatted(deckId));
        }
        if (deck.getDeck() == null) {
            return Optional.of("deck '%s' has no deck data".formatted(deckId));
        }
        if (deck.getStats() == null || deck.getStats().getSummary() == null) {
            return Optional.of("deck '%s' has no stats summary".formatted(deckId));
        }
        return Optional.empty();
    }

    /** STARTING → ACTIVE: creates the game for every round and table up front. */
    public static void createTournamentTables(String tourName) {
        TournamentMetadata tournament = getTournamentReadyToStart(tourName);

        // dont setup the tournament games if no rounds have been created
        if (!tournament.isRoundsConfig()) {
            return;
        }

        String tournamentName = tournament.getName();

        List<String> deckIssues = validateTournamentPlayerDecks(tournament);
        if (!deckIssues.isEmpty()) {
            throw new IllegalStateException(
                    "Cannot create tournament tables for '%s'. The following players have deck issues: %s"
                            .formatted(tournamentName, String.join("; ", deckIssues)));
        }

        for (int round = 1; round <= tournament.getNumberOfRounds(); round++) {
            for (int table = 1; table <= tournament.getNumberOfTables(); table++) {
                List<TournamentPlayer> players = getPlayers(tournamentName, round, table);
                if (players == null || players.isEmpty()) {
                    logger.warn("Skipping tournament table creation for tournament '{}', round {}, table {} because no players were found",
                            tournamentName, round, table);
                    continue;
                }
                createTable(tournament, round, table, players);
            }
        }

        transition(require(tournamentName), TournamentStatus.ACTIVE);
    }

    /**
     * Creates (or recreates) the game for a single round/table: a fresh {@code JolGame} is built,
     * registered, seeded with each player's tournament deck, and started. Shared by
     * {@link #createTournamentTables} (bulk creation while STARTING) and {@link #recreateTable}
     * (single-table rebuild on an ACTIVE tournament).
     */
    private static void createTable(TournamentMetadata tournament, int round, int table, List<TournamentPlayer> players) {
        String tournamentName = tournament.getName();
        String gameName = roundTableName(tournamentName, round, table);
        String gameId = UUID.randomUUID().toString();

        // Create Game
        GameService.create(gameName, gameId, "SYSTEM", Visibility.PUBLIC, GameFormat.from(tournament.getDeckFormat()));
        // Link to tournament immediately so a partial failure below still leaves this
        // game discoverable (and thus clearable) by clearTournamentGames on re-import.
        GameService.get(gameName).setTournamentName(tournamentName);
        JolGame jolGame = new JolGame(gameId, new GameData(gameId, gameName));

        for (TournamentPlayer player : players) {
            String playerName = player.getName();
            TournamentRegistration registration = getRegistrations(tournamentName, playerName).orElseThrow();
            String deckId = registration.getDeck();
            ExtendedDeck deck = getTournamentDeck(tournamentName, deckId);

            // Create Registration
            RegistrationService.registerDeck(gameName, playerName, deckId, deck.getDeck().getName(), deck.getStats().getSummary());

            // Add player and deck
            jolGame.addPlayer(playerName, deck.getDeck());

            copyDeckToGame(tournament.getId(), gameId, deckId);
        }

        // Set order and start
        jolGame.startGame(players.stream().map(TournamentPlayer::getName).toList());
        String playerName = players.getFirst().getName();
        PlayerGameActivityService.pingPlayer(playerName, gameName);

        // Save game
        GameService.saveGame(jolGame);

        // Update status
        GameService.get(gameName).setStatus(GameStatus.ACTIVE);
    }

    /** Copies a player's tournament deck into the game's folder, if it is not already there. */
    public static void copyDeckToGame(String tournamentId, String gameId, String deckId) {
        Path gameDeckPath = DataPaths.path("games", gameId, deckId + ".json");
        Path tournamentDeckPath = DataPaths.path("tournaments", tournamentId, deckId + ".json");
        if (!Files.exists(gameDeckPath)) {
            try {
                Files.createDirectories(gameDeckPath.getParent());
                Files.copy(tournamentDeckPath, gameDeckPath, StandardCopyOption.REPLACE_EXISTING);
            } catch (IOException e) {
                logger.error("Unable to copy tournament deck file '{}' to game deck file '{}'",
                        tournamentDeckPath, gameDeckPath, e);
            }
        }
    }

    /**
     * Destructively rebuilds a single round/table on an ACTIVE tournament: deletes the existing
     * game (and its data files/registrations) for that table, overwrites just that table's seating,
     * and creates a brand new game from the supplied CSV. All other rounds/tables are untouched.
     * Not available once play has ended ({@code FINALISING}): by then it is too late to restart a game.
     * <p>
     * This is irreversible - callers (the admin UI) are expected to gate it behind a strong,
     * explicit confirmation before invoking it.
     */
    public static void recreateTable(String tourName, int round, int table, String csvData) throws IOException {
        TournamentDefinition definition = require(tourName);
        if (definition.getStatus() != TournamentStatus.ACTIVE) {
            throw new IllegalStateException("Tournament '%s' is not ACTIVE - cannot recreate a table".formatted(tourName));
        }

        List<TournamentPlayer> players = parseSingleTableCsv(csvData, round, table);
        if (players.isEmpty()) {
            throw new IllegalStateException("No players found in CSV data for round %d, table %d".formatted(round, table));
        }

        Set<String> newPlayerNames = new LinkedHashSet<>();
        for (TournamentPlayer player : players) {
            if (!newPlayerNames.add(player.getName())) {
                throw new IllegalStateException("Player '%s' appears more than once in the new table".formatted(player.getName()));
            }
        }

        // Reject if any of the new players are already seated at a different table in the same round
        Map<Integer, List<TournamentPlayer>> roundTables = definition.getRounds().getOrDefault(round, Map.of());
        List<String> conflicts = new ArrayList<>();
        roundTables.forEach((otherTable, seated) -> {
            if (otherTable.equals(table)) return;
            seated.forEach(tp -> {
                if (newPlayerNames.contains(tp.getName())) {
                    conflicts.add("%s (table %d)".formatted(tp.getName(), otherTable));
                }
            });
        });
        if (!conflicts.isEmpty()) {
            throw new IllegalStateException(
                    "Cannot recreate round %d, table %d: player(s) already seated elsewhere in this round: %s"
                            .formatted(round, table, String.join(", ", conflicts)));
        }

        List<String> deckIssues = new ArrayList<>();
        for (TournamentPlayer player : players) {
            describePlayerDeckIssue(tourName, player.getName())
                    .ifPresent(reason -> deckIssues.add("%s (%s)".formatted(player.getName(), reason)));
        }
        if (!deckIssues.isEmpty()) {
            throw new IllegalStateException(
                    "Cannot recreate round %d, table %d for '%s'. The following players have deck issues: %s"
                            .formatted(round, table, tourName, String.join("; ", deckIssues)));
        }

        // Delete the existing game for this table, if any - data files and registrations included
        String gameName = roundTableName(tourName, round, table);
        GameInfo existing = GameService.get(gameName);
        if (existing != null) {
            GameService.remove(gameName, existing.getId());
        }
        RegistrationService.clearRegistrations(gameName);

        // Overwrite just this round/table's seating - every other round/table is untouched
        definition.setTable(round, table, players);

        // Recreate the game
        createTable(new TournamentMetadata(definition), round, table, players);

        INSTANCE.persist();
    }

    private static List<TournamentPlayer> parseSingleTableCsv(String csvData, int round, int table) throws IOException {
        String cleaned = sanitizeCsvData(csvData);

        CSVFormat format = CSVFormat.DEFAULT.builder()
                .setHeader("Round", "Table", "Player")
                .setSkipHeaderRecord(true)
                .setTrim(true)
                .build();

        List<TournamentPlayer> players = new ArrayList<>();
        try (CSVParser parser = CSVParser.parse(new StringReader(cleaned), format)) {
            for (CSVRecord record : parser) {
                int csvRound = parseIntColumn(record, "Round");
                int csvTable = parseIntColumn(record, "Table");
                if (csvRound != round || csvTable != table) {
                    throw new IOException(String.format(
                            "CSV row %d is for Round %d, Table %d but this action only recreates Round %d, Table %d",
                            record.getRecordNumber(), csvRound, csvTable, round, table));
                }

                String playerName = PlayerService.canonicalize(record.get("Player"));
                if (playerName == null || playerName.isEmpty()) continue;

                TournamentPlayer tp = new TournamentPlayer();
                tp.setName(playerName);
                players.add(tp);
            }
        }
        return players;
    }

    private static JolGame requireOpenGame(String gameName) {
        if (GameService.get(gameName) == null) {
            throw new IllegalStateException("'%s' has no open game - it may already be closed".formatted(gameName));
        }
        return GameService.getGameByName(gameName);
    }

    private static List<TournamentPlayer> requireSeating(TournamentDefinition definition, int round, int table) {
        List<TournamentPlayer> players = definition.getPlayers(round, table);
        if (players == null || players.isEmpty()) {
            throw new IllegalStateException("Tournament '%s' has nobody seated at round %d, table %d".formatted(definition.getName(), round, table));
        }
        return players;
    }

    /**
     * Times out a round table once play has ended: every surviving player gets ½ VP and is ousted.
     * The table stays open so a judge can check, and correct with the in-game commands, the scores
     * before {@link #closeTable closing} it.
     */
    public static void timeoutTable(String tourName, int round, int table) {
        TournamentDefinition definition = require(tourName);
        requireStatus(definition, "time out a table", TournamentStatus.FINALISING);
        String gameName = roundTableName(tourName, round, table);
        List<TournamentPlayer> players = requireSeating(definition, round, table);
        JolGame game = requireOpenGame(gameName);
        boolean anySurvivor = players.stream().anyMatch(tp -> game.getPool(tp.getName()) > 0);
        if (!anySurvivor) {
            throw new IllegalStateException("'%s' has already finished - every player is out of pool".formatted(gameName));
        }
        game.timeout();
        JolAdmin.saveGameState(game, true);
        logger.info("Timed out {}", gameName);
    }

    /**
     * Closes a finished round table: every player must be out of pool (ousted, withdrawn or timed out).
     * The game's VP are recorded on the seating, the game win is derived with {@link GameOutcome#gameWinner},
     * and the game ends through the standard flow (which also writes its history).
     */
    public static void closeTable(String tourName, int round, int table) {
        TournamentDefinition definition = require(tourName);
        requireStatus(definition, "close a table", TournamentStatus.ACTIVE, TournamentStatus.FINALISING);
        String gameName = roundTableName(tourName, round, table);
        List<TournamentPlayer> players = requireSeating(definition, round, table);
        JolGame game = requireOpenGame(gameName);

        List<String> stillPlaying = players.stream()
                .map(TournamentPlayer::getName)
                .filter(name -> game.getPool(name) > 0)
                .toList();
        if (!stillPlaying.isEmpty()) {
            throw new IllegalStateException("Cannot close '%s' - still in the game: %s".formatted(gameName, String.join(", ", stillPlaying)));
        }

        Map<String, Double> vpByPlayer = new LinkedHashMap<>();
        for (TournamentPlayer tp : players) {
            vpByPlayer.put(tp.getName(), game.getVictoryPoints(tp.getName()));
        }
        String winner = GameOutcome.gameWinner(vpByPlayer).orElse(null);
        for (TournamentPlayer tp : players) {
            tp.setVp(vpByPlayer.get(tp.getName()).floatValue());
            tp.setGw(tp.getName().equals(winner));
        }
        INSTANCE.persist();

        JolAdmin.endGame(gameName, true);
        logger.info("Closed {}", gameName);
    }

    // --- Standings ---

    /**
     * A round table's results: as recorded on the tournament when the table was closed, or - for
     * tables closed before results were recorded there - from the game's history entry.
     */
    private static List<TournamentPlayer> tableResults(String tournamentName, int round, int table,
                                                       List<TournamentPlayer> seated, Map<String, GameHistory> history) {
        boolean recorded = seated.stream().anyMatch(tp -> tp.getVp() > 0 || tp.isGw());
        GameHistory entry = history.get(roundTableName(tournamentName, round, table));
        if (recorded || entry == null) {
            return seated;
        }
        return entry.getResults().stream().map(result -> {
            TournamentPlayer tp = new TournamentPlayer();
            tp.setName(result.getPlayerName());
            tp.setVp(result.getVictoryPoints() == null ? 0f : result.getVictoryPoints().floatValue());
            tp.setGw(result.isGameWin());
            return tp;
        }).toList();
    }

    /** The latest history entry of each of the tournament's games, by game name. */
    private static Map<String, GameHistory> tournamentHistory(String tournamentName) {
        String prefix = tournamentName + ": ";
        Map<String, GameHistory> latest = new HashMap<>();
        HistoryService.getHistory().entrySet().stream()
                .filter(e -> e.getValue().getName() != null && e.getValue().getName().startsWith(prefix))
                .sorted(Map.Entry.comparingByKey())
                .forEach(e -> latest.put(e.getValue().getName(), e.getValue()));
        return latest;
    }

    /** Preliminary standings: most game wins, then most victory points. Players level on both share a rank. */
    public static List<TournamentStanding> getStandings(String tourName) {
        TournamentDefinition def = INSTANCE.tournaments.get(tourName);
        if (def == null || def.getRounds() == null || def.getRounds().isEmpty()) return List.of();

        Map<String, Float> vpTotals = new LinkedHashMap<>();
        Map<String, Integer> gwCounts = new LinkedHashMap<>();
        def.getRegistrations().forEach(reg -> {
            vpTotals.put(reg.getPlayer(), 0f);
            gwCounts.put(reg.getPlayer(), 0);
        });

        Map<String, GameHistory> history = tournamentHistory(tourName);
        def.getRounds().forEach((round, tables) -> tables.forEach((table, seated) ->
                tableResults(tourName, round, table, seated, history).forEach(tp -> {
                    vpTotals.merge(tp.getName(), tp.getVp(), Float::sum);
                    if (tp.isGw()) gwCounts.merge(tp.getName(), 1, Integer::sum);
                })));

        Map<String, String> veknByPlayer = def.getRegistrations().stream()
                .collect(Collectors.toMap(TournamentRegistration::getPlayer, r -> r.getVekn() != null ? r.getVekn() : "", (a, b) -> a));

        List<String> sorted = new ArrayList<>(vpTotals.keySet());
        sorted.sort(Comparator
                .<String>comparingInt(p -> -gwCounts.getOrDefault(p, 0))
                .thenComparingDouble(p -> -vpTotals.getOrDefault(p, 0f)));

        List<TournamentStanding> standings = new ArrayList<>();
        int rank = 1;
        for (int i = 0; i < sorted.size(); i++) {
            if (i > 0) {
                String prev = sorted.get(i - 1), curr = sorted.get(i);
                boolean sameTier = gwCounts.getOrDefault(prev, 0).equals(gwCounts.getOrDefault(curr, 0))
                        && Float.compare(vpTotals.getOrDefault(prev, 0f), vpTotals.getOrDefault(curr, 0f)) == 0;
                if (!sameTier) rank = i + 1;
            }
            String player = sorted.get(i);
            standings.add(new TournamentStanding(player, veknByPlayer.getOrDefault(player, ""),
                    gwCounts.getOrDefault(player, 0), vpTotals.getOrDefault(player, 0f), rank));
        }
        return standings;
    }

    // --- Finals ---

    /**
     * Sets the finalists in seed order (best seed first). Before the final table is created this
     * chooses the finalists and clears any seating; afterwards only the seed order of the same
     * finalists may change, since it decides a tied final.
     */
    public static void setFinalists(String tourName, List<String> seeding) {
        TournamentDefinition definition = require(tourName);
        requireStatus(definition, "seed the final", TournamentStatus.FINALS);
        List<String> finalists = List.copyOf(seeding);
        if (finalists.isEmpty() || new HashSet<>(finalists).size() != finalists.size()) {
            throw new IllegalStateException("The seeding must list each finalist exactly once");
        }
        TournamentFinals finals = definition.getFinals();
        if (GameService.get(finalTableName(tourName)) != null) {
            if (!new HashSet<>(finalists).equals(new HashSet<>(finals.getSeeding()))) {
                throw new IllegalStateException("The final table has started - the seed order can change, but not the finalists");
            }
            finals.setSeeding(new ArrayList<>(finalists));
        } else {
            List<String> unregistered = finalists.stream()
                    .filter(player -> definition.getRegistration(player).map(TournamentRegistration::getDeck).isEmpty())
                    .toList();
            if (!unregistered.isEmpty()) {
                throw new IllegalStateException("Not registered with a deck: " + String.join(", ", unregistered));
            }
            finals.setSeeding(new ArrayList<>(finalists));
            finals.setSeating(new ArrayList<>());
        }
        INSTANCE.persist();
        WebSocketRegistry.notifyMain();
    }

    /** Sets the order the finalists sit at the final table. Must be the seeded finalists, each once. */
    public static void setFinalSeating(String tourName, List<String> seating) {
        TournamentDefinition definition = require(tourName);
        requireStatus(definition, "seat the final", TournamentStatus.FINALS);
        if (GameService.get(finalTableName(tourName)) != null) {
            throw new IllegalStateException("The final table has already started - the seating can no longer change");
        }
        List<String> seeding = definition.getFinals().getSeeding();
        if (seating.size() != seeding.size() || !new HashSet<>(seating).equals(new HashSet<>(seeding))) {
            throw new IllegalStateException("The seating must list each seeded finalist exactly once");
        }
        definition.getFinals().setSeating(new ArrayList<>(seating));
        INSTANCE.persist();
    }

    /** Starts the final table, seated in the agreed seating order (or seed order if no seating was saved). */
    public static void createFinal(String tourName) {
        TournamentDefinition definition = require(tourName);
        requireStatus(definition, "start the final", TournamentStatus.FINALS);
        TournamentFinals finals = definition.getFinals();
        if (finals.getSeeding().isEmpty()) {
            throw new IllegalStateException("Choose the finalists before starting the final");
        }
        String gameName = finalTableName(tourName);
        if (GameService.get(gameName) != null) {
            throw new IllegalStateException("The final table has already started");
        }
        List<String> seating = finals.getSeating().isEmpty() ? finals.getSeeding() : finals.getSeating();
        if (finals.getSeating().isEmpty()) {
            finals.setSeating(new ArrayList<>(seating));
        }

        String gameId = UUID.randomUUID().toString();
        GameService.create(gameName, gameId, "SYSTEM", Visibility.PUBLIC, definition.getDeckFormat());
        // Link to tournament immediately so a partial failure below still leaves this game discoverable.
        GameService.get(gameName).setTournamentName(tourName);
        JolGame jolGame = new JolGame(gameId, new GameData(gameId, gameName));
        for (String playerName : seating) {
            String deckId = definition.getRegistration(playerName).map(TournamentRegistration::getDeck).orElseThrow();
            ExtendedDeck deck = getTournamentDeck(tourName, deckId);
            if (deck == null) {
                throw new IllegalStateException("Unable to read the tournament deck of " + playerName);
            }
            RegistrationService.registerDeck(gameName, playerName, deckId, deck.getDeck().getName(), deck.getStats().getSummary());
            jolGame.addPlayer(playerName, deck.getDeck());
            copyDeckToGame(definition.getId(), gameId, deckId);
        }
        jolGame.startGame(seating);
        GameService.saveGame(jolGame);
        GameService.get(gameName).setStatus(GameStatus.ACTIVE);
        INSTANCE.persist();
        GlobalChatService.chat("SYSTEM", String.format("Game %s started", gameName));
        WebSocketRegistry.notifyMain();
        // Notifications are best effort: the final is already created and saved
        for (String playerName : seating) {
            try {
                JolAdmin.pingPlayer(playerName, gameName);
            } catch (RuntimeException | LinkageError e) {
                logger.warn("Unable to notify {} that {} has started: {}", playerName, gameName, e.toString());
            }
        }
    }

    /**
     * FINALS → COMPLETE: records each finalist's VP and the winner - most VP, a tie going to the best
     * seed ({@link GameOutcome#finalWinner}) - then ends the final through the standard flow. The final
     * is monitored by an admin, so it is closed as it stands: there is no timeout.
     */
    public static void closeFinal(String tourName) {
        TournamentDefinition definition = require(tourName);
        requireStatus(definition, "close the final", TournamentStatus.FINALS);
        String gameName = finalTableName(tourName);
        JolGame game = requireOpenGame(gameName);
        TournamentFinals finals = definition.getFinals();

        List<String> finalists = finals.getSeating().isEmpty() ? finals.getSeeding() : finals.getSeating();
        Map<String, Double> vpByPlayer = new LinkedHashMap<>();
        for (String player : finalists) {
            vpByPlayer.put(player, game.getVictoryPoints(player));
        }
        String winner = GameOutcome.finalWinner(vpByPlayer, finals.getSeeding()).orElse(null);
        finals.setResults(toResults(vpByPlayer, winner));
        finals.setWinner(winner);
        INSTANCE.persist();

        JolAdmin.endGame(gameName, true);
        transition(definition, TournamentStatus.COMPLETE);
        if (winner != null) {
            GlobalChatService.chat("SYSTEM", String.format("%s has won %s", winner, tourName));
        }
    }

    private static List<TournamentPlayer> toResults(Map<String, Double> vpByPlayer, String winner) {
        return vpByPlayer.entrySet().stream().map(e -> {
            TournamentPlayer tp = new TournamentPlayer();
            tp.setName(e.getKey());
            tp.setVp(e.getValue().floatValue());
            tp.setGw(e.getKey().equals(winner));
            return tp;
        }).toList();
    }

    // --- Cleanup ---

    /** Builds the archive of a tournament: definition, standings, decks and the history of its games. */
    public static TournamentArchive buildArchive(String tourName) {
        TournamentDefinition definition = require(tourName);
        TournamentArchive archive = new TournamentArchive();
        archive.setArchivedAt(OffsetDateTime.now());
        archive.setDefinition(definition);
        archive.setStandings(getStandings(tourName));
        definition.getRegistrations().stream()
                .filter(reg -> reg.getDeck() != null)
                .sorted(Comparator.comparing(TournamentRegistration::getPlayer, String.CASE_INSENSITIVE_ORDER))
                .forEach(reg -> {
                    ExtendedDeck deck = getTournamentDeck(tourName, reg.getDeck());
                    if (deck != null) archive.getDecks().put(reg.getPlayer(), deck);
                });
        archive.setGames(tournamentHistory(tourName).values().stream()
                .sorted(Comparator.comparing(GameHistory::getName))
                .toList());
        return archive;
    }

    static Path archivePath(TournamentDefinition definition) {
        String slug = definition.getName().replaceAll("[^A-Za-z0-9]+", "-").replaceAll("(^-|-$)", "");
        String date = OffsetDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        return DataPaths.path("tournament-archives", "%s-%s-%s.json".formatted(date, slug, definition.getId()));
    }

    /**
     * Archives a COMPLETE tournament, then removes it: any game still left (there should be none),
     * its deck folder, and its entry. Returns the archive written.
     */
    public static TournamentArchive cleanup(String tourName) throws IOException {
        TournamentDefinition definition = require(tourName);
        requireStatus(definition, "clean up", TournamentStatus.COMPLETE);

        TournamentArchive archive = buildArchive(tourName);
        if (!INSTANCE.isTestModeEnabled()) {
            Path path = archivePath(definition);
            Files.createDirectories(path.getParent());
            objectMapper.writeValue(path.toFile(), archive);
            logger.info("Archived tournament '{}' to {}", tourName, path);
        }

        for (String gameName : tournamentGames(tourName)) {
            logger.warn("Cleanup of tournament '{}' is ending leftover game {}", tourName, gameName);
            JolAdmin.endGame(gameName, false);
        }
        FileUtils.deleteDirectory(DataPaths.path("tournaments", definition.getId()).toFile());
        INSTANCE.tournaments.remove(tourName);
        INSTANCE.persist();
        WebSocketRegistry.notifyMain();
        logger.info("Cleaned up tournament '{}'", tourName);
        return archive;
    }

    // --- One-off status reconciliation ---

    /**
     * Brings tournaments run under the old lifecycle - where a tournament stayed ACTIVE through its
     * final - to the status their games show. Only touches ACTIVE tournaments that already have a
     * final (live or in history), which the current lifecycle never produces, so it is safe to run
     * at every start-up.
     * <ul>
     *     <li>final in history → COMPLETE, with the final's results copied from history</li>
     *     <li>final still open, round tables still open → FINALISING</li>
     *     <li>final still open, all round tables closed → FINALS</li>
     * </ul>
     * Where the final is still open, the stored seeding is the order the final was started in: it is
     * kept as the seating, and must be checked as the seed order before the final is closed.
     *
     * @return a line describing each change made
     */
    public static List<String> reconcileLegacyStatuses() {
        List<String> changes = new ArrayList<>();
        for (TournamentDefinition definition : List.copyOf(INSTANCE.tournaments.values())) {
            if (definition.getStatus() != TournamentStatus.ACTIVE) continue;
            String name = definition.getName();
            String finalName = finalTableName(name);
            TournamentFinals finals = definition.getFinals();
            GameHistory playedFinal = tournamentHistory(name).get(finalName);
            if (playedFinal != null) {
                if (finals.getResults().isEmpty()) {
                    Map<String, Double> vpByPlayer = new LinkedHashMap<>();
                    playedFinal.getResults().forEach(r -> vpByPlayer.put(r.getPlayerName(), r.getVictoryPoints() == null ? 0 : r.getVictoryPoints()));
                    String winner = playedFinal.getResults().stream().filter(PlayerResult::isGameWin).map(PlayerResult::getPlayerName).findFirst()
                            .or(() -> GameOutcome.finalWinner(vpByPlayer, finals.getSeeding()))
                            .orElse(null);
                    finals.setResults(toResults(vpByPlayer, winner));
                    finals.setWinner(winner);
                }
                definition.setStatus(TournamentStatus.COMPLETE);
                changes.add("'%s': final played on %s - ACTIVE → COMPLETE".formatted(name, playedFinal.getEnded()));
            } else if (GameService.get(finalName) != null) {
                if (finals.getSeating().isEmpty()) {
                    finals.setSeating(new ArrayList<>(finals.getSeeding()));
                }
                List<String> open = openRoundGames(name);
                TournamentStatus next = open.isEmpty() ? TournamentStatus.FINALS : TournamentStatus.FINALISING;
                definition.setStatus(next);
                changes.add("'%s': final open, %d round table(s) open - ACTIVE → %s; check the seed order before closing the final"
                        .formatted(name, open.size(), next));
            }
        }
        if (!changes.isEmpty()) {
            changes.forEach(change -> logger.warn("Tournament status reconciled: {}", change));
            INSTANCE.persist();
        }
        return changes;
    }

    @Override
    protected void persist() {
        if (shouldSkipPersistence()) {
            logger.debug("Skipping persistence - {} mode", isTestModeEnabled() ? "test" : "shutdown");
            return;
        }

        try {
            logger.debug("Persisting {} tournaments", tournaments.size());
            objectMapper.writeValue(PERSISTENCE_PATH.toFile(), tournaments.values());
            logger.debug("Successfully persisted tournaments");
        } catch (IOException e) {
            logger.error("Unable to save tournaments");
        }
    }

    @Override
    protected void load() {
        TypeFactory typeFactory = objectMapper.getTypeFactory();
        if (!Files.exists(PERSISTENCE_PATH)) {
            logger.info("No existing tournaments file found");
            return;
        }

        try {
            CollectionType collectionType = typeFactory.constructCollectionType(List.class, TournamentDefinition.class);
            List<TournamentDefinition> tournamentsList = objectMapper.readValue(PERSISTENCE_PATH.toFile(), collectionType);
            tournamentsList.forEach(t -> tournaments.put(t.getName(), t));
            logger.info("Loaded {} tournaments", tournamentsList.size());
        } catch (IOException e) {
            logger.error("Unable to load tournaments", e);
        }
    }

    public static void createTournament(TournamentDefinition tournamentDefinition) {
        INSTANCE.tournaments.put(tournamentDefinition.getName(), tournamentDefinition);
    }

    public static void removeTournament(String name) {
        INSTANCE.tournaments.remove(name);
    }

    public static TournamentDefinition getTournament(String nameOfTournament) {
        return INSTANCE.tournaments.get(nameOfTournament);
    }
}
