package net.deckserver.storage.json.system;

import lombok.Data;
import lombok.NoArgsConstructor;
import net.deckserver.storage.json.deck.ExtendedDeck;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Everything kept about a tournament once it is cleaned up: its definition (registrations, seating,
 * recorded round results and the final), the standings, every registered deck and the history entry
 * of each of its games.
 */
@Data
@NoArgsConstructor
public class TournamentArchive {
    private OffsetDateTime archivedAt;
    private TournamentDefinition definition;
    private List<TournamentStanding> standings = new ArrayList<>();
    /** Registered deck of each player, by player name. */
    private Map<String, ExtendedDeck> decks = new LinkedHashMap<>();
    /** History entries of the tournament's round and final games. */
    private List<GameHistory> games = new ArrayList<>();
}
