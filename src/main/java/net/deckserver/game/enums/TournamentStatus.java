package net.deckserver.game.enums;

import com.fasterxml.jackson.annotation.JsonCreator;

import java.util.Map;
import java.util.Set;

/**
 * Lifecycle of a tournament. Separate from {@link GameStatus}, which describes a single game.
 *
 * <pre>
 * EDIT → STARTING → ACTIVE → FINALISING → FINALS → COMPLETE → (cleanup removes the tournament)
 * </pre>
 *
 * <ul>
 *     <li>{@code EDIT} – draft, only visible to tournament admins</li>
 *     <li>{@code STARTING} – published; players register and pick decks, admins build seating</li>
 *     <li>{@code ACTIVE} – round games are being played</li>
 *     <li>{@code FINALISING} – play has ended; judges time out and close the remaining round tables</li>
 *     <li>{@code FINALS} – finalists are seeded and seated, and the final table is played</li>
 *     <li>{@code COMPLETE} – the final has been closed; the tournament can be archived and cleaned up</li>
 * </ul>
 */
public enum TournamentStatus {
    EDIT,
    STARTING,
    ACTIVE,
    FINALISING,
    FINALS,
    COMPLETE;

    private static final Map<TournamentStatus, Set<TournamentStatus>> TRANSITIONS = Map.of(
            EDIT, Set.of(STARTING),
            STARTING, Set.of(ACTIVE),
            ACTIVE, Set.of(FINALISING),
            FINALISING, Set.of(FINALS),
            FINALS, Set.of(COMPLETE),
            COMPLETE, Set.of()
    );

    public boolean canTransitionTo(TournamentStatus next) {
        return TRANSITIONS.get(this).contains(next);
    }

    /**
     * Reads a stored status. {@code CLOSED} was used by the previous lifecycle to hide a finished
     * tournament; it is retired and now reads as {@code COMPLETE}.
     */
    @JsonCreator
    public static TournamentStatus fromValue(String value) {
        if ("CLOSED".equals(value)) {
            return COMPLETE;
        }
        return TournamentStatus.valueOf(value);
    }
}
