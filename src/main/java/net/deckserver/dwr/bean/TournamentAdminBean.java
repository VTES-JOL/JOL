package net.deckserver.dwr.bean;

import lombok.Getter;
import net.deckserver.dwr.model.PlayerModel;
import net.deckserver.game.enums.TournamentStatus;
import net.deckserver.services.TournamentService;
import net.deckserver.storage.json.system.TournamentMetadata;

import java.util.Comparator;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;

@Getter
public class TournamentAdminBean {

    /** Tournaments needing the admin's attention first. */
    private static final Map<String, Integer> STATUS_ORDER = Map.of(
            "FINALISING", 0, "FINALS", 1, "ACTIVE", 2, "STARTING", 3, "EDIT", 4, "COMPLETE", 5);

    private final List<TournamentMetadata> tournaments;

    public TournamentAdminBean(PlayerModel playerModel) {
        tournaments = TournamentService.getTournamentsWithStatus(EnumSet.allOf(TournamentStatus.class))
                .stream()
                .sorted(Comparator
                        .comparingInt((TournamentMetadata t) -> STATUS_ORDER.getOrDefault(t.getStatus(), 6))
                        .thenComparing(TournamentMetadata::getName, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }
}
