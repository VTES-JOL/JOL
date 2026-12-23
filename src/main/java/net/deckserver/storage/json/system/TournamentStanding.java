package net.deckserver.storage.json.system;

/** One player's place in a tournament's preliminary standings: game wins first, then victory points. */
public record TournamentStanding(String player, String vekn, int gw, float vp, int rank) {
}
