package net.deckserver.jobs;

import net.deckserver.services.GameService;
import net.deckserver.services.TournamentService;
import net.deckserver.storage.json.system.GameInfo;
import net.deckserver.storage.json.system.TournamentMetadata;
import net.deckserver.storage.json.system.TournamentPlayer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;

/**
 * Restores any tournament deck file missing from the folder of a tournament game that is still
 * open. Tournament status changes are all made by tournament admins; none happen here.
 */
public class TournamentJob implements Runnable {

    private static final Logger log = LoggerFactory.getLogger(TournamentJob.class);

    @Override
    public void run() {
        try {
            checkForDecks();
        } catch (RuntimeException e) {
            log.error("Tournament deck check failed", e);
        }
    }

    private void checkForDecks() {
        for (TournamentMetadata tournament : TournamentService.getActiveTournaments()) {
            String tournamentName = tournament.getName();
            for (int round = 1; round <= tournament.getNumberOfRounds(); round++) {
                for (int table = 1; table <= tournament.getNumberOfTables(); table++) {
                    List<TournamentPlayer> players = TournamentService.getPlayers(tournamentName, round, table);
                    if (players == null) continue;
                    copyMissingDecks(tournament, TournamentService.roundTableName(tournamentName, round, table),
                            players.stream().map(TournamentPlayer::getName).toList());
                }
            }
            copyMissingDecks(tournament, TournamentService.finalTableName(tournamentName), tournament.getFinalsSeeding());
        }
    }

    private void copyMissingDecks(TournamentMetadata tournament, String gameName, List<String> players) {
        // Closed tables no longer have a game - nothing to restore
        GameInfo gameInfo = GameService.get(gameName);
        if (gameInfo == null || players == null) return;
        for (String playerName : players) {
            TournamentService.getRegistrations(tournament.getName(), playerName)
                    .map(registration -> registration.getDeck())
                    .ifPresent(deckId -> TournamentService.copyDeckToGame(tournament.getId(), gameInfo.getId(), deckId));
        }
    }
}
