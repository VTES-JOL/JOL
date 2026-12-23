package net.deckserver.services;

import com.fasterxml.jackson.databind.ObjectMapper;
import net.deckserver.game.enums.GameFormat;
import net.deckserver.game.enums.TournamentStatus;
import net.deckserver.game.enums.TournamentFormat;
import net.deckserver.game.enums.Visibility;
import net.deckserver.storage.json.deck.ExtendedDeck;
import net.deckserver.storage.json.system.GameHistory;
import net.deckserver.storage.json.system.GameInfo;
import net.deckserver.storage.json.system.PlayerResult;
import net.deckserver.storage.json.system.TournamentArchive;
import net.deckserver.storage.json.system.TournamentDefinition;
import net.deckserver.storage.json.system.TournamentInviteStatus;
import net.deckserver.storage.json.system.TournamentMetadata;
import net.deckserver.storage.json.system.TournamentPlayer;
import net.deckserver.storage.json.system.TournamentRegistration;
import net.deckserver.storage.json.system.TournamentStanding;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.junitpioneer.jupiter.SetEnvironmentVariable;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.assertThrows;

@SetEnvironmentVariable(key = "JOL_DATA", value = "src/test/resources/data")
@SetEnvironmentVariable(key = "ENABLE_TEST_MODE", value = "true")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class TournamentLifecycleTest {

    private static final String DRAFT_TOURNAMENT = "Work in Progress Tournament Design";
    private static final String REGISTRATION_OPEN_TOURNAMENT = "Registrations Open";
    private static final String SEATING_PHASE_TOURNAMENT = "Setup Round Seating";
    private static final String ACTIVE_TOURNAMENT = "Rounds are being played";
    private static final String FINALS_TOURNAMENT = "Test - Finals Seeding";

    // --- Phase: EDIT (Draft) ---

    @Test
    @Order(1)
    void edit_tournament_is_not_visible_to_players() {
        List<String> names = TournamentService.getOpenTournaments()
                .stream().map(TournamentMetadata::getName).toList();
        assertThat(names, not(hasItem(DRAFT_TOURNAMENT)));
    }

    @Test
    @Order(2)
    void edit_tournament_appears_in_admin_list_with_edit_status() {
        List<String> names = TournamentService.getTournamentsWithStatus(List.of(TournamentStatus.EDIT))
                .stream().map(TournamentMetadata::getName).toList();
        assertThat(names, hasItem(DRAFT_TOURNAMENT));
    }

    @Test
    @Order(3)
    void edit_tournament_has_edit_status_in_metadata() {
        TournamentMetadata draft = TournamentService.getTournamentsWithStatus(
                        List.of(TournamentStatus.EDIT, TournamentStatus.STARTING, TournamentStatus.ACTIVE))
                .stream().filter(t -> t.getName().equals(DRAFT_TOURNAMENT)).findFirst().orElseThrow();
        assertThat(draft.getStatus(), is("EDIT"));
    }

    // --- Phase: STARTING (registration window open) ---

    @Test
    @Order(4)
    void starting_with_open_registration_is_visible_to_players() {
        List<String> names = TournamentService.getOpenTournaments()
                .stream().map(TournamentMetadata::getName).toList();
        assertThat(names, hasItem(REGISTRATION_OPEN_TOURNAMENT));
    }

    @Test
    @Order(5)
    void starting_tournament_shows_player_as_registered_when_signed_up() {
        TournamentMetadata tournament = TournamentService.getOpenTournaments("Player1")
                .stream().filter(t -> t.getName().equals(REGISTRATION_OPEN_TOURNAMENT))
                .findFirst().orElseThrow();
        assertThat(tournament.isRegistered(), is(true));
    }

    @Test
    @Order(6)
    void starting_tournament_shows_unregistered_player_as_not_registered() {
        TournamentMetadata tournament = TournamentService.getOpenTournaments("Player9")
                .stream().filter(t -> t.getName().equals(REGISTRATION_OPEN_TOURNAMENT))
                .findFirst().orElseThrow();
        assertThat(tournament.isRegistered(), is(false));
    }

    @Test
    @Order(7)
    void registered_tournaments_includes_open_tournament_for_registered_player() {
        List<String> names = TournamentService.getRegisteredTournaments("Player1")
                .stream().map(TournamentInviteStatus::getName).toList();
        assertThat(names, hasItem(REGISTRATION_OPEN_TOURNAMENT));
    }

    @Test
    @Order(8)
    void registered_tournaments_excludes_tournament_for_unregistered_player() {
        List<String> names = TournamentService.getRegisteredTournaments("Player9")
                .stream().map(TournamentInviteStatus::getName).toList();
        assertThat(names, not(hasItem(REGISTRATION_OPEN_TOURNAMENT)));
    }

    @Test
    @Order(9)
    void open_registration_tournament_has_all_registered_players() {
        List<TournamentRegistration> registrations = TournamentService.getRegistrations(REGISTRATION_OPEN_TOURNAMENT);
        assertThat(registrations, hasSize(8));
        assertThat(registrations.stream().map(TournamentRegistration::getPlayer).toList(),
                hasItems("Player1", "Player2", "Player3", "Player4", "Player5", "Player6", "Player7", "Player8"));
    }

    // --- Phase: STARTING (registration closed, seating phase) ---

    @Test
    @Order(10)
    void starting_with_closed_registration_not_visible_to_players() {
        List<String> names = TournamentService.getOpenTournaments()
                .stream().map(TournamentMetadata::getName).toList();
        assertThat(names, not(hasItem(SEATING_PHASE_TOURNAMENT)));
    }

    @Test
    @Order(11)
    void starting_with_closed_registration_excluded_from_registered_view() {
        List<String> names = TournamentService.getRegisteredTournaments("Player1")
                .stream().map(TournamentInviteStatus::getName).toList();
        assertThat(names, not(hasItem(SEATING_PHASE_TOURNAMENT)));
    }

    @Test
    @Order(12)
    void get_tournament_ready_to_start_finds_starting_tournament_regardless_of_play_dates() {
        TournamentMetadata meta = TournamentService.getTournamentReadyToStart(SEATING_PHASE_TOURNAMENT);
        assertThat(meta.getName(), is(SEATING_PHASE_TOURNAMENT));
        assertThat(meta.getStatus(), is("STARTING"));
    }

    @Test
    @Order(13)
    void get_tournament_ready_to_start_throws_for_non_starting_tournament() {
        assertThrows(IllegalStateException.class,
                () -> TournamentService.getTournamentReadyToStart(ACTIVE_TOURNAMENT));
    }

    @Test
    @Order(14)
    void get_registrations_returns_all_players_for_seating_phase_tournament() {
        List<TournamentRegistration> registrations = TournamentService.getRegistrations(SEATING_PHASE_TOURNAMENT);
        assertThat(registrations, hasSize(8));
    }

    // --- Phase: ACTIVE (play) ---

    @Test
    @Order(15)
    void active_tournament_not_shown_in_open_tournaments_for_players() {
        List<String> names = TournamentService.getOpenTournaments()
                .stream().map(TournamentMetadata::getName).toList();
        assertThat(names, not(hasItem(ACTIVE_TOURNAMENT)));
    }

    @Test
    @Order(16)
    void active_tournament_not_shown_in_registered_tournaments_view() {
        List<String> names = TournamentService.getRegisteredTournaments("Player1")
                .stream().map(TournamentInviteStatus::getName).toList();
        assertThat(names, not(hasItem(ACTIVE_TOURNAMENT)));
    }

    @Test
    @Order(17)
    void active_tournament_appears_in_admin_list_by_status() {
        List<String> names = TournamentService.getTournamentsWithStatus(List.of(TournamentStatus.ACTIVE))
                .stream().map(TournamentMetadata::getName).toList();
        assertThat(names, hasItem(ACTIVE_TOURNAMENT));
    }

    // --- Phase: Finals invites ---

    @Test
    @Order(18)
    void finals_invite_is_empty_for_player_not_in_any_seeding() {
        assertThat(TournamentService.getFinalsInvites("Player9"), is(empty()));
    }

    @Test
    @Order(19)
    void finals_invite_returned_for_player_listed_in_finals_tournament_seeding() {
        List<String> names = TournamentService.getFinalsInvites("Player1")
                .stream().map(TournamentMetadata::getName).toList();
        assertThat(names, hasItem(FINALS_TOURNAMENT));
        // Seeding saved while rounds were still being played is not an invite yet
        assertThat(names, not(hasItem(ACTIVE_TOURNAMENT)));
    }

    @Test
    @Order(20)
    void finals_invite_metadata_contains_full_seeding_list() {
        TournamentMetadata t = TournamentService.getFinalsInvites("Player6")
                .stream().filter(m -> m.getName().equals(FINALS_TOURNAMENT))
                .findFirst().orElseThrow();
        assertThat(t.getFinalsSeeding(), contains("Player8", "Player1", "Player6", "Player5", "Player4"));
    }

    // --- Mutation tests (run last to avoid corrupting state for read tests above) ---

    @Test
    @Order(21)
    void publish_changes_status_from_edit_to_starting() {
        assertThat(TournamentService.getTournamentsWithStatus(List.of(TournamentStatus.EDIT))
                .stream().map(TournamentMetadata::getName).toList(), hasItem(DRAFT_TOURNAMENT));

        TournamentService.publish(DRAFT_TOURNAMENT);

        assertThat(TournamentService.getTournamentsWithStatus(List.of(TournamentStatus.EDIT))
                .stream().map(TournamentMetadata::getName).toList(), not(hasItem(DRAFT_TOURNAMENT)));
        assertThat(TournamentService.getTournamentsWithStatus(List.of(TournamentStatus.STARTING))
                .stream().map(TournamentMetadata::getName).toList(), hasItem(DRAFT_TOURNAMENT));
    }

    @Test
    @Order(22)
    void clear_registrations_removes_all_player_registrations() {
        assertThat(TournamentService.getRegistrations(REGISTRATION_OPEN_TOURNAMENT), hasSize(8));

        TournamentService.clearRegistrations(REGISTRATION_OPEN_TOURNAMENT);

        assertThat(TournamentService.getRegistrations(REGISTRATION_OPEN_TOURNAMENT), is(empty()));
    }

    @Test
    @Order(23)
    void clear_registrations_is_idempotent_when_already_empty() {
        TournamentService.clearRegistrations(REGISTRATION_OPEN_TOURNAMENT);
        assertThat(TournamentService.getRegistrations(REGISTRATION_OPEN_TOURNAMENT), is(empty()));
    }

    @Test
    @Order(24)
    void clear_registrations_on_one_tournament_does_not_affect_others() {
        assertThat(TournamentService.getRegistrations(SEATING_PHASE_TOURNAMENT), hasSize(8));
    }

    // --- Round CSV import ---

    @Test
    @Order(25)
    void import_rounds_from_csv_parses_well_formed_data() throws IOException {
        String csv = """
                Round,Table,Player
                1,1,Player1
                1,1,Player2
                """;

        TournamentService.importRoundsFromCsv(SEATING_PHASE_TOURNAMENT, csv);

        List<TournamentPlayer> players = TournamentService.getPlayers(SEATING_PHASE_TOURNAMENT, 1, 1);
        assertThat(players.stream().map(TournamentPlayer::getName).toList(),
                containsInAnyOrder("Player1", "Player2"));
    }

    @Test
    @Order(26)
    void import_rounds_from_csv_tolerates_bom_and_curly_quotes() throws IOException {
        String csv = "﻿Round,Table,Player\n” 7 ”,”2”,Player3\n";

        TournamentService.importRoundsFromCsv(SEATING_PHASE_TOURNAMENT, csv);

        List<TournamentPlayer> players = TournamentService.getPlayers(SEATING_PHASE_TOURNAMENT, 7, 2);
        assertThat(players.stream().map(TournamentPlayer::getName).toList(), hasItem("Player3"));
    }

    @Test
    @Order(27)
    void import_rounds_from_csv_throws_helpful_error_and_leaves_state_untouched() {
        String csv = "Round,Table,Player\n1,1,Player1\nabc,2,Player2\n";

        Map<Integer, Map<Integer, List<TournamentPlayer>>> before = TournamentService.getTournament(SEATING_PHASE_TOURNAMENT).getRounds();

        IOException exception = assertThrows(IOException.class,
                () -> TournamentService.importRoundsFromCsv(SEATING_PHASE_TOURNAMENT, csv));

        assertThat(exception.getMessage(), allOf(
                containsString("record 2"),
                containsString("'Round'"),
                containsString("abc")));
        assertThat(TournamentService.getTournament(SEATING_PHASE_TOURNAMENT).getRounds(), is(before));
    }

    @Test
    @Order(28)
    void import_rounds_from_csv_clears_stale_games_for_starting_tournament() throws IOException {
        String gameName = SEATING_PHASE_TOURNAMENT + ": Round 1 - Table 1";
        String gameId = UUID.randomUUID().toString();
        GameService.create(gameName, gameId, "SYSTEM", Visibility.PUBLIC, GameFormat.STANDARD);
        GameService.get(gameName).setTournamentName(SEATING_PHASE_TOURNAMENT);
        assertThat(GameService.getGamesByTournament(SEATING_PHASE_TOURNAMENT), hasSize(1));

        TournamentDefinition tournament = TournamentService.getTournament(SEATING_PHASE_TOURNAMENT);
        assertThat(tournament.getStatus(), is(TournamentStatus.STARTING));

        TournamentService.importRoundsFromCsv(SEATING_PHASE_TOURNAMENT, "Round,Table,Player\n1,1,Player1\n");

        assertThat(GameService.getGamesByTournament(SEATING_PHASE_TOURNAMENT), is(empty()));
    }

    @Test
    @Order(29)
    void create_tournament_tables_fails_fast_and_names_player_missing_registration() throws IOException {
        TournamentService.importRoundsFromCsv(SEATING_PHASE_TOURNAMENT, "Round,Table,Player\n1,1,PlayerGhost\n");

        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.createTournamentTables(SEATING_PHASE_TOURNAMENT));

        assertThat(exception.getMessage(), allOf(
                containsString("PlayerGhost"),
                containsString("no registration found")));
        assertThat(GameService.existsGame(SEATING_PHASE_TOURNAMENT + ": Round 1 - Table 1"), is(false));
    }

    @Test
    @Order(30)
    void create_tournament_tables_reports_single_deck_issue_once_across_rounds() throws IOException {
        String tourName = "Single Deck Validation Test";
        TournamentService.createTournament(newTournament(tourName, TournamentFormat.SINGLE_DECK));
        TournamentService.importRoundsFromCsv(tourName, "Round,Table,Player\n1,1,PlayerGhost\n2,1,PlayerGhost\n");

        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.createTournamentTables(tourName));

        assertThat(occurrences(exception.getMessage(), "PlayerGhost"), is(1));
        assertThat(exception.getMessage(), not(containsString("Round ")));
    }

    @Test
    @Order(31)
    void create_tournament_tables_reports_multi_deck_issue_per_round() throws IOException {
        String tourName = "Multi Deck Validation Test";
        TournamentService.createTournament(newTournament(tourName, TournamentFormat.MULTI_DECK));
        TournamentService.importRoundsFromCsv(tourName, "Round,Table,Player\n1,1,PlayerGhost\n2,1,PlayerGhost\n");

        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.createTournamentTables(tourName));

        assertThat(occurrences(exception.getMessage(), "PlayerGhost"), is(2));
        assertThat(exception.getMessage(), allOf(containsString("Round 1:"), containsString("Round 2:")));
    }

    // --- Recreate a single round/table on an ACTIVE tournament ---

    @Test
    @Order(32)
    void recreate_table_requires_active_tournament() {
        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.recreateTable(SEATING_PHASE_TOURNAMENT, 1, 1, "Round,Table,Player\n1,1,Player1\n"));

        assertThat(exception.getMessage(), containsString("not ACTIVE"));
    }

    @Test
    @Order(33)
    void recreate_table_rejects_csv_rows_for_a_different_table() throws IOException {
        String tourName = "Recreate Table Mismatch";
        seatActiveTournamentWithTwoTables(tourName);
        String gameName = tourName + ": Round 1 - Table 1";

        IOException exception = assertThrows(IOException.class,
                () -> TournamentService.recreateTable(tourName, 1, 1, "Round,Table,Player\n1,2,PlayerX\n"));

        assertThat(exception.getMessage(), allOf(containsString("Table 2"), containsString("Table 1")));
        assertThat(GameService.existsGame(gameName), is(true));
    }

    @Test
    @Order(34)
    void recreate_table_rejects_player_already_seated_at_another_table_in_same_round() throws IOException {
        String tourName = "Recreate Table Conflict";
        seatActiveTournamentWithTwoTables(tourName);

        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.recreateTable(tourName, 1, 1, "Round,Table,Player\n1,1,Player5\n1,1,Player2\n"));

        assertThat(exception.getMessage(), allOf(containsString("Player5"), containsString("table 2")));
        assertThat(TournamentService.getPlayers(tourName, 1, 1).stream().map(TournamentPlayer::getName).toList(),
                containsInAnyOrder("Player1", "Player2", "Player3", "Player4"));
    }

    @Test
    @Order(35)
    void recreate_table_fails_fast_for_missing_registration_and_leaves_state_untouched() throws IOException {
        String tourName = "Recreate Table Deck Issue";
        seatActiveTournamentWithTwoTables(tourName);
        String gameName = tourName + ": Round 1 - Table 1";

        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.recreateTable(tourName, 1, 1, "Round,Table,Player\n1,1,PlayerGhost\n"));

        assertThat(exception.getMessage(), allOf(containsString("PlayerGhost"), containsString("no registration found")));
        assertThat(GameService.existsGame(gameName), is(true));
        assertThat(TournamentService.getPlayers(tourName, 1, 1).stream().map(TournamentPlayer::getName).toList(),
                containsInAnyOrder("Player1", "Player2", "Player3", "Player4"));
    }

    @Test
    @Order(36)
    void recreate_table_replaces_game_and_seating_leaving_other_tables_untouched() throws IOException {
        String tourName = "Recreate Table Happy Path";
        seatActiveTournamentWithTwoTables(tourName);
        String gameName = tourName + ": Round 1 - Table 1";
        GameInfo before = GameService.get(gameName);

        TournamentService.recreateTable(tourName, 1, 1, "Round,Table,Player\n1,1,Player1\n1,1,Player3\n");

        GameInfo after = GameService.get(gameName);
        assertThat(after, is(notNullValue()));
        assertThat(after.getId(), not(is(before.getId())));
        assertThat(TournamentService.getPlayers(tourName, 1, 1).stream().map(TournamentPlayer::getName).toList(),
                containsInAnyOrder("Player1", "Player3"));
        assertThat(TournamentService.getPlayers(tourName, 1, 2).stream().map(TournamentPlayer::getName).toList(),
                containsInAnyOrder("Player5", "Player6"));
        assertThat(GameService.existsGame(tourName + ": Round 1 - Table 2"), is(true));
    }

    // --- Registration is only open while STARTING ---

    @Test
    @Order(37)
    void registration_changes_are_ignored_once_the_tournament_is_active() throws IOException {
        String tourName = "Registration Closed Once Active";
        seatActiveTournamentWithTwoTables(tourName);
        String deckBefore = TournamentService.getRegistrations(tourName, "Player1").orElseThrow().getDeck();

        TournamentService.joinTournament(tourName, "Player7", "00000000");
        TournamentService.registerDeck(tourName, "Player1", loadTestDeck("deck1.json"));
        TournamentService.leaveTournament(tourName, "Player2");

        assertThat(TournamentService.getRegistrations(tourName, "Player7").isPresent(), is(false));
        assertThat(TournamentService.getRegistrations(tourName, "Player1").orElseThrow().getDeck(), is(deckBefore));
        assertThat(TournamentService.getRegistrations(tourName, "Player2").isPresent(), is(true));
    }

    @Test
    @Order(38)
    void re_registering_a_deck_deletes_the_previous_deck_file() throws IOException {
        String tourName = "Deck Re-registration";
        TournamentDefinition def = newTournament(tourName, TournamentFormat.SINGLE_DECK);
        def.setRegistrationEnd(OffsetDateTime.now().plusDays(1));
        TournamentService.createTournament(def);
        TournamentService.joinTournament(tourName, "Player1", "00000000");
        TournamentService.registerDeck(tourName, "Player1", loadTestDeck("deck1.json"));
        String first = TournamentService.getRegistrations(tourName, "Player1").orElseThrow().getDeck();

        TournamentService.registerDeck(tourName, "Player1", loadTestDeck("deck1.json"));
        String second = TournamentService.getRegistrations(tourName, "Player1").orElseThrow().getDeck();

        assertThat(second, not(is(first)));
        assertThat(Files.exists(DataPaths.path("tournaments", def.getId(), first + ".json")), is(false));
        assertThat(Files.exists(DataPaths.path("tournaments", def.getId(), second + ".json")), is(true));
    }

    // --- Lifecycle transitions ---

    @Test
    @Order(39)
    void status_can_only_move_forward_one_step() throws IOException {
        String tourName = "Transition Guards";
        seatActiveTournamentWithTwoTables(tourName);

        assertThrows(IllegalStateException.class, () -> TournamentService.publish(tourName));
        assertThrows(IllegalStateException.class, () -> TournamentService.startFinals(tourName));
        assertThrows(IllegalStateException.class, () -> TournamentService.closeFinal(tourName));
        assertThrows(IllegalStateException.class, () -> TournamentService.cleanup(tourName));
        assertThat(TournamentService.getTournament(tourName).getStatus(), is(TournamentStatus.ACTIVE));

        TournamentService.endPlay(tourName);
        assertThat(TournamentService.getTournament(tourName).getStatus(), is(TournamentStatus.FINALISING));
        assertThrows(IllegalStateException.class, () -> TournamentService.endPlay(tourName));
    }

    @Test
    @Order(40)
    void seating_is_locked_once_tables_are_created() throws IOException {
        String tourName = "Seating Locked";
        seatActiveTournamentWithTwoTables(tourName);

        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.importRoundsFromCsv(tourName, "Round,Table,Player\n1,1,Player1\n"));
        assertThat(exception.getMessage(), containsString("ACTIVE"));
        assertThrows(IllegalStateException.class, () -> TournamentService.resetRounds(tourName));
        assertThat(GameService.existsGame(tourName + ": Round 1 - Table 1"), is(true));
    }

    @Test
    @Order(41)
    void timeout_is_only_available_once_play_has_ended() throws IOException {
        String tourName = "Timeout Needs Finalising";
        seatActiveTournamentWithTwoTables(tourName);

        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.timeoutTable(tourName, 1, 1));
        assertThat(exception.getMessage(), containsString("FINALISING"));
    }

    @Test
    @Order(42)
    void recreate_table_is_refused_once_play_has_ended() throws IOException {
        String tourName = "No Recreate When Finalising";
        seatActiveTournamentWithTwoTables(tourName);
        TournamentService.endPlay(tourName);

        IllegalStateException exception = assertThrows(IllegalStateException.class,
                () -> TournamentService.recreateTable(tourName, 1, 1, "Round,Table,Player\n1,1,Player1\n1,1,Player3\n"));
        assertThat(exception.getMessage(), containsString("not ACTIVE"));
    }

    @Test
    @Order(43)
    void finalising_tables_are_timed_out_then_closed_separately() throws IOException {
        String tourName = "Finalising Flow";
        seatActiveTournamentWithTwoTables(tourName);
        String table1 = tourName + ": Round 1 - Table 1";
        TournamentService.endPlay(tourName);

        // Survivors still have pool: the table cannot be closed yet
        IllegalStateException notFinished = assertThrows(IllegalStateException.class,
                () -> TournamentService.closeTable(tourName, 1, 1));
        assertThat(notFinished.getMessage(), allOf(containsString("still in the game"), containsString("Player1")));

        // Finals refused while tables are open, naming them
        IllegalStateException tablesOpen = assertThrows(IllegalStateException.class,
                () -> TournamentService.startFinals(tourName));
        assertThat(tablesOpen.getMessage(), allOf(containsString("2 round table(s)"), containsString(table1)));

        // Time out: survivors get ½ VP and are ousted, but the table stays open for the judge
        TournamentService.timeoutTable(tourName, 1, 1);
        assertThat(GameService.existsGame(table1), is(true));
        assertThat(GameService.getGameByName(table1).getVictoryPoints("Player1"), is(0.5));
        assertThat(GameService.getGameByName(table1).getPool("Player1"), is(0));
        assertThrows(IllegalStateException.class, () -> TournamentService.timeoutTable(tourName, 1, 1));

        // A judge corrects a score before closing
        GameService.getGameByName(table1).updateVP("Player2", 1.5f);

        TournamentService.closeTable(tourName, 1, 1);
        assertThat(GameService.existsGame(table1), is(false));
        Map<String, TournamentPlayer> results = new java.util.HashMap<>();
        TournamentService.getPlayers(tourName, 1, 1).forEach(tp -> results.put(tp.getName(), tp));
        assertThat(results.get("Player1").getVp(), is(0.5f));
        assertThat(results.get("Player2").getVp(), is(2.0f));
        assertThat(results.get("Player2").isGw(), is(true));
        assertThat(results.get("Player1").isGw(), is(false));

        TournamentService.timeoutTable(tourName, 1, 2);
        TournamentService.closeTable(tourName, 1, 2);
        assertThat(TournamentService.openRoundGames(tourName), is(empty()));

        TournamentService.startFinals(tourName);
        assertThat(TournamentService.getTournament(tourName).getStatus(), is(TournamentStatus.FINALS));
    }

    // --- Finals: seeding (seed order) is kept separate from seating (table order) ---

    @Test
    @Order(44)
    void final_is_seated_by_seating_and_won_on_seed_when_tied() throws IOException {
        String tourName = "Finals Flow";
        bringToFinals(tourName);

        assertThrows(IllegalStateException.class,
                () -> TournamentService.setFinalists(tourName, List.of("Player1", "PlayerGhost")));
        assertThrows(IllegalStateException.class,
                () -> TournamentService.setFinalists(tourName, List.of("Player1", "Player1")));

        List<String> seeding = List.of("Player2", "Player1", "Player5", "Player3", "Player6");
        TournamentService.setFinalists(tourName, seeding);
        assertThrows(IllegalStateException.class,
                () -> TournamentService.setFinalSeating(tourName, List.of("Player1", "Player2", "Player3", "Player4", "Player5")));
        List<String> seating = List.of("Player6", "Player3", "Player1", "Player5", "Player2");
        TournamentService.setFinalSeating(tourName, seating);

        TournamentService.createFinal(tourName);
        String finalTable = tourName + ": Final Table";
        assertThat(GameService.existsGame(finalTable), is(true));
        assertThat(GameService.get(finalTable).getTournamentName(), is(tourName));
        assertThat(GameService.getGameByName(finalTable).getPlayers(), contains(seating.toArray()));
        assertThrows(IllegalStateException.class, () -> TournamentService.createFinal(tourName));

        // Once started, the seating is fixed, the seed order of the same finalists may still be corrected
        assertThrows(IllegalStateException.class, () -> TournamentService.setFinalSeating(tourName, seeding));
        assertThrows(IllegalStateException.class,
                () -> TournamentService.setFinalists(tourName, List.of("Player2", "Player1", "Player5", "Player3", "Player4")));
        TournamentService.setFinalists(tourName, List.of("Player1", "Player2", "Player5", "Player3", "Player6"));
        assertThat(TournamentService.getTournament(tourName).getFinals().getSeating(), contains(seating.toArray()));

        // Player2 and Player3 tie on 2 VP; Player2 is the better seed
        GameService.getGameByName(finalTable).updateVP("Player2", 2f);
        GameService.getGameByName(finalTable).updateVP("Player3", 2f);
        GameService.getGameByName(finalTable).updateVP("Player6", 1f);
        TournamentService.closeFinal(tourName);

        TournamentDefinition def = TournamentService.getTournament(tourName);
        assertThat(def.getStatus(), is(TournamentStatus.COMPLETE));
        assertThat(def.getFinals().getWinner(), is("Player2"));
        assertThat(def.getFinals().getResults(), hasSize(5));
        assertThat(GameService.existsGame(finalTable), is(false));
    }

    // --- Cleanup ---

    @Test
    @Order(45)
    void cleanup_archives_then_removes_the_tournament_and_everything_left_of_it() throws IOException {
        String tourName = "Cleanup Flow";
        bringToFinals(tourName);
        TournamentService.setFinalists(tourName, List.of("Player1", "Player2", "Player3", "Player5", "Player6"));
        TournamentService.createFinal(tourName);
        TournamentService.closeFinal(tourName);
        String tournamentId = TournamentService.getTournament(tourName).getId();
        // A game left behind (there should be none on a correctly run tournament)
        String strayGame = tourName + ": Round 1 - Table 9";
        GameService.create(strayGame, UUID.randomUUID().toString(), "SYSTEM", Visibility.PUBLIC, GameFormat.STANDARD);
        GameService.get(strayGame).setTournamentName(tourName);

        TournamentArchive archive = TournamentService.cleanup(tourName);

        assertThat(archive.getDefinition().getName(), is(tourName));
        assertThat(archive.getDefinition().getFinals().getWinner(), is(notNullValue()));
        assertThat(archive.getStandings(), hasSize(6));
        assertThat(archive.getDecks().keySet(), containsInAnyOrder("Player1", "Player2", "Player3", "Player4", "Player5", "Player6"));
        assertThat(TournamentService.getTournament(tourName), is(nullValue()));
        assertThat(GameService.existsGame(strayGame), is(false));
        assertThat(Files.exists(DataPaths.path("tournaments", tournamentId)), is(false));
    }

    // --- Standings fall back to history for tables closed before results were recorded ---

    @Test
    @Order(46)
    void standings_use_history_for_tables_without_recorded_results() {
        String tourName = "Standings From History";
        TournamentDefinition def = newTournament(tourName, TournamentFormat.SINGLE_DECK);
        def.setStatus(TournamentStatus.FINALS);
        for (String player : List.of("Player1", "Player2", "Player3", "Player4")) {
            def.getRegistrations().add(new TournamentRegistration(player, "00000000"));
        }
        def.setRounds(Map.of(1, Map.of(1, List.of(seat("Player1"), seat("Player2"), seat("Player3"), seat("Player4")))));
        TournamentService.createTournament(def);
        HistoryService.addGame(OffsetDateTime.now(), history(tourName + ": Round 1 - Table 1",
                "Player1", 1.0, false, "Player2", 0.0, false, "Player3", 3.0, true, "Player4", 0.0, false));

        List<TournamentStanding> standings = TournamentService.getStandings(tourName);

        assertThat(standings.getFirst().player(), is("Player3"));
        assertThat(standings.getFirst().gw(), is(1));
        assertThat(standings.getFirst().vp(), is(3.0f));
        assertThat(standings.get(1).player(), is("Player1"));
    }

    // --- One-off reconciliation of tournaments left ACTIVE by the old lifecycle ---

    @Test
    @Order(47)
    void legacy_tournaments_are_reconciled_from_their_finals() {
        String played = "Legacy Final Played";
        TournamentDefinition playedDef = newTournament(played, TournamentFormat.SINGLE_DECK);
        playedDef.setStatus(TournamentStatus.ACTIVE);
        playedDef.getFinals().setSeeding(List.of("Player1", "Player2", "Player3", "Player4", "Player5"));
        TournamentService.createTournament(playedDef);
        HistoryService.addGame(OffsetDateTime.now(), history(played + ": Final Table",
                "Player1", 1.0, false, "Player2", 3.0, true, "Player3", 0.0, false, "Player4", 1.0, false, "Player5", 0.0, false));

        String openFinal = "Legacy Final Open";
        TournamentDefinition openDef = newTournament(openFinal, TournamentFormat.SINGLE_DECK);
        openDef.setStatus(TournamentStatus.ACTIVE);
        openDef.getFinals().setSeeding(List.of("Player5", "Player4", "Player3", "Player2", "Player1"));
        TournamentService.createTournament(openDef);
        for (String game : List.of(openFinal + ": Final Table", openFinal + ": Round 2 - Table 3")) {
            GameService.create(game, UUID.randomUUID().toString(), "SYSTEM", Visibility.PUBLIC, GameFormat.STANDARD);
            GameService.get(game).setTournamentName(openFinal);
        }

        List<String> changes = TournamentService.reconcileLegacyStatuses();

        assertThat(changes, hasSize(2));
        assertThat(playedDef.getStatus(), is(TournamentStatus.COMPLETE));
        assertThat(playedDef.getFinals().getWinner(), is("Player2"));
        assertThat(playedDef.getFinals().getResults(), hasSize(5));
        assertThat(openDef.getStatus(), is(TournamentStatus.FINALISING));
        assertThat(openDef.getFinals().getSeating(), contains("Player5", "Player4", "Player3", "Player2", "Player1"));
        // An ACTIVE tournament with no final is left alone, and a second run changes nothing
        assertThat(TournamentService.getTournament(ACTIVE_TOURNAMENT).getStatus(), is(TournamentStatus.ACTIVE));
        assertThat(TournamentService.reconcileLegacyStatuses(), is(empty()));
    }

    @Test
    @Order(48)
    void retired_closed_status_reads_as_complete() throws IOException {
        TournamentStatus status = new ObjectMapper().readValue("\"CLOSED\"", TournamentStatus.class);
        assertThat(status, is(TournamentStatus.COMPLETE));
    }

    /** Builds a tournament with two closed round tables, moved on to FINALS. */
    private static void bringToFinals(String tourName) throws IOException {
        seatActiveTournamentWithTwoTables(tourName);
        TournamentService.endPlay(tourName);
        for (int table = 1; table <= 2; table++) {
            TournamentService.timeoutTable(tourName, 1, table);
            TournamentService.closeTable(tourName, 1, table);
        }
        TournamentService.startFinals(tourName);
    }

    private static TournamentPlayer seat(String name) {
        TournamentPlayer tp = new TournamentPlayer();
        tp.setName(name);
        return tp;
    }

    private static GameHistory history(String gameName, Object... playerVpGw) {
        GameHistory history = new GameHistory();
        history.setName(gameName);
        for (int i = 0; i < playerVpGw.length; i += 3) {
            PlayerResult result = new PlayerResult();
            result.setPlayerName((String) playerVpGw[i]);
            result.setVictoryPoints((Double) playerVpGw[i + 1]);
            result.setGameWin((Boolean) playerVpGw[i + 2]);
            history.getResults().add(result);
        }
        return history;
    }

    /** Builds an ACTIVE tournament with two real tables (Round 1: Table 1 = Players 1-4, Table 2 = Players 5-6). */
    private static void seatActiveTournamentWithTwoTables(String tourName) throws IOException {
        TournamentDefinition def = newTournament(tourName, TournamentFormat.SINGLE_DECK);
        def.setRegistrationStart(OffsetDateTime.now().minusDays(2));
        def.setRegistrationEnd(OffsetDateTime.now().plusDays(1));
        TournamentService.createTournament(def);

        ExtendedDeck deck = loadTestDeck("deck1.json");
        for (String player : List.of("Player1", "Player2", "Player3", "Player4", "Player5", "Player6")) {
            TournamentService.joinTournament(tourName, player, "00000000");
            TournamentService.registerDeck(tourName, player, deck);
        }

        TournamentService.importRoundsFromCsv(tourName, """
                Round,Table,Player
                1,1,Player1
                1,1,Player2
                1,1,Player3
                1,1,Player4
                1,2,Player5
                1,2,Player6
                """);
        TournamentService.createTournamentTables(tourName);
    }

    private static ExtendedDeck loadTestDeck(String fileName) throws IOException {
        return new ObjectMapper().readValue(Paths.get("src/test/resources/data/decks/" + fileName).toFile(), ExtendedDeck.class);
    }

    private static TournamentDefinition newTournament(String name, TournamentFormat format) {
        TournamentDefinition def = new TournamentDefinition();
        def.setName(name);
        def.setFormat(format);
        def.setDeckFormat(GameFormat.STANDARD);
        def.setNumberOfRounds(2);
        def.setStatus(TournamentStatus.STARTING);
        OffsetDateTime now = OffsetDateTime.now();
        def.setRegistrationStart(now.minusDays(2));
        def.setRegistrationEnd(now.minusDays(1));
        def.setPlayStarts(now.minusHours(1));
        def.setPlayEnds(now.plusDays(1));
        return def;
    }

    private static int occurrences(String text, String needle) {
        return (int) Pattern.compile(Pattern.quote(needle)).matcher(text).results().count();
    }
}
