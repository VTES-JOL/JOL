package net.deckserver.jobs;

import net.deckserver.services.MetricsService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Rebuilds the KPI tab's statistics in the background, so a page load only reads the latest snapshot.
 */
public class KpiSnapshotJob implements Runnable {

    private static final Logger logger = LoggerFactory.getLogger(KpiSnapshotJob.class);

    @Override
    public void run() {
        try {
            MetricsService.refreshSnapshot();
        } catch (Exception e) {
            // A scheduled task that throws is never run again, so keep the previous snapshot and try next time
            logger.error("Failed to rebuild KPI snapshot", e);
        }
    }
}
