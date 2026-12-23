package net.deckserver.storage.json.system;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

@Data
public class TournamentFinals {
    /** Finalists in seed order (best seed first), taken from the preliminary standings. Used to break ties in the final. */
    private List<String> seeding = new ArrayList<>();
    /** Finalists in table order, as agreed during the seating procedure. The final table is started in this order. */
    private List<String> seating = new ArrayList<>();
    /** Each finalist's victory points, recorded when the final is closed. {@code gw} marks the tournament winner. */
    private List<TournamentPlayer> results = new ArrayList<>();
    /** The tournament winner, recorded when the final is closed. */
    private String winner;
}
