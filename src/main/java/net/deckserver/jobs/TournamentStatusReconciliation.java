package net.deckserver.jobs;

import net.deckserver.services.TournamentService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Runs once at server startup: moves tournaments left ACTIVE by the old lifecycle (which had no
 * FINALISING, FINALS or COMPLETE) to the status their games show. See
 * {@link TournamentService#reconcileLegacyStatuses()}.
 */
public class TournamentStatusReconciliation implements Runnable {

    private static final Logger logger = LoggerFactory.getLogger(TournamentStatusReconciliation.class);

    @Override
    public void run() {
        try {
            int changed = TournamentService.reconcileLegacyStatuses().size();
            logger.info("Tournament status reconciliation complete: {} tournament(s) updated", changed);
        } catch (RuntimeException e) {
            logger.error("Tournament status reconciliation failed", e);
        }
    }
}
