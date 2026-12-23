package net.deckserver.services;

import net.deckserver.rest.StatisticsResource;
import net.deckserver.storage.json.system.GameHistory;
import net.deckserver.storage.json.system.PlayerResult;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junitpioneer.jupiter.SetEnvironmentVariable;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

@SetEnvironmentVariable(key = "JOL_DATA", value = "src/test/resources/data")
@SetEnvironmentVariable(key = "ENABLE_TEST_MODE", value = "true")
class StatisticsServiceTest {

    private static final StatisticsResource.StatsRequest ALL = new StatisticsResource.StatsRequest(0, "", "", false);

    @Test
    void top3IgnoresNullKeys() {
        YearMonth month = YearMonth.of(2026, 12);
        GameHistory game = game("g1", "2026-12-01T10:00:00Z", "2026-12-05T10:00:00Z",
                result("A", null, true), result("B", "Deck B", true));

        List<Map.Entry<String, Long>> top = StatisticsService.getTop3(List.of(game), month, PlayerResult::getDeckName);

        assertEquals(1, top.size());
        assertEquals("Deck B", top.get(0).getKey());
    }

    @Test
    void metricsDateRangeIncludesBothEnds() {
        var day = OffsetDateTime.of(2026, 12, 1, 10, 0, 0, 0, ZoneOffset.UTC);
        var metrics = List.of(new MetricsService.PlayerMetricDto(day, "A", "Game", true, false, false));
        var sameDay = new StatisticsResource.StatsRequest(0, "2026-12-01", "2026-12-01", false);

        Map<String, List<Long>> result = StatisticsService.getMetrics(sameDay, metrics, MetricsService.PlayerMetricDto::playerName);

        assertEquals(1L, result.get("A").get(0));
    }

    @Test
    void pingReactionUsesFirstSuccessfulResponseOfTarget() {
        var t0 = OffsetDateTime.of(2026, 12, 1, 10, 0, 0, 0, ZoneOffset.UTC);
        List<MetricsService.CommandMetricDto> commands = new java.util.ArrayList<>(List.of(
                new MetricsService.CommandMetricDto(t0, "INFO", "A", "Game", "ping B"),
                new MetricsService.CommandMetricDto(t0.plusMinutes(5), "ERROR", "B", "Game", "bad command"),
                new MetricsService.CommandMetricDto(t0.plusMinutes(10), "INFO", "B", "Other", "draw"),
                new MetricsService.CommandMetricDto(t0.plusMinutes(30), "INFO", "B", "Game", "draw"),
                new MetricsService.CommandMetricDto(t0.plusMinutes(40), "INFO", "B", "Game", "play 1")));
        commands.add(null);

        List<StatisticsService.Reaction> reactions = StatisticsService.getPingReaction(ALL, commands);

        assertEquals(1, reactions.size());
        assertEquals("B", reactions.get(0).targetPlayer());
        assertEquals("draw", reactions.get(0).toCommand());
        assertEquals("0d 00h 30m 00s", reactions.get(0).reactionTime());
    }

    @Test
    void malformedLogLinesAreSkipped(@TempDir Path dir) throws IOException {
        Path metrics = dir.resolve("metrics.log");
        Files.writeString(metrics, """
                2026,12,1,10,"A","Game","true","false","false"
                2026,12,23,1
                2026,xx,1,10,"A","Game","true","false"
                """);
        Path commands = dir.resolve("Game.log");
        Files.writeString(commands, """
                2026-12-01T10:00:00,123 INFO [A] draw
                2026-12-01T10:00:01,123 INFO [A] clear Ping
                a continuation line
                not-a-date INFO [A] draw
                """);

        assertEquals(1, MetricsService.readMetrics(metrics).size());
        List<MetricsService.CommandMetricDto> parsed = MetricsService.readCommands(commands);
        assertEquals(1, parsed.size());
        assertEquals("Game", parsed.get(0).gameName());
    }

    @Test
    void similarPlayersCountsSharedHours() {
        var h10 = OffsetDateTime.of(2026, 12, 1, 10, 0, 0, 0, ZoneOffset.UTC);
        var h11 = h10.plusHours(1);
        var h12 = h10.plusHours(2);
        var metrics = List.of(
                new MetricsService.PlayerMetricDto(h10, "A", "Game", true, false, false),
                new MetricsService.PlayerMetricDto(h11, "A", "Game", true, false, false),
                new MetricsService.PlayerMetricDto(h11, "B", "Game", true, false, false),
                new MetricsService.PlayerMetricDto(h12, "B", "Game", true, false, false),
                new MetricsService.PlayerMetricDto(h12, "C", "Game", true, false, false));

        List<MetricsService.PlayerSimilarity> similar = MetricsService.findSimilarPlayers(metrics, "A");

        assertEquals(2, similar.size());
        MetricsService.PlayerSimilarity b = similar.get(0);
        assertEquals("B", b.playerName());
        assertEquals(1, b.sharedHours());
        assertEquals(1.0 / 3, b.jaccardScore(), 1e-9);
        assertEquals(0.5, b.yourOverlapScore(), 1e-9);
        assertEquals(0, similar.get(1).sharedHours());
    }

    private static GameHistory game(String name, String started, String ended, PlayerResult... results) {
        GameHistory game = new GameHistory();
        game.setName(name);
        game.setStarted(started);
        game.setEnded(ended);
        game.setResults(List.of(results));
        return game;
    }

    private static PlayerResult result(String player, String deck, boolean win) {
        PlayerResult result = new PlayerResult();
        result.setPlayerName(player);
        result.setDeckName(deck);
        result.setVictoryPoints(win ? 3.0 : 0.0);
        result.setGameWin(win);
        return result;
    }
}
