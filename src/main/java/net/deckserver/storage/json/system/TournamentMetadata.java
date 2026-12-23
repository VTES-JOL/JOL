package net.deckserver.storage.json.system;

import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.format.DateTimeFormatter;
import java.util.List;

@Data
@NoArgsConstructor
public class TournamentMetadata {
    private String id;
    private String name;
    private String deckFormat;
    private String registrationEndTime;
    private String startTime;
    private String endTime;
    private List<String> rules;
    private String conditions;
    private List<String> specialRules;
    private boolean registered;
    private boolean decksChosen;
    private long playerCount;
    private int numberOfRounds;
    private int numberOfTables;
    private List<String> finalsSeeding;
    private List<String> finalsSeating;
    private String finalsWinner;
    private boolean roundsConfig;
    private String status;

    public TournamentMetadata(TournamentDefinition definition) {
        this.id = definition.getId();
        this.name = definition.getName();
        this.deckFormat = definition.getDeckFormat().getLabel();
        this.registrationEndTime = definition.getRegistrationEnd().format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
        this.startTime = definition.getPlayStarts().format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
        this.endTime = definition.getPlayEnds().format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
        this.rules = definition.getRules();
        this.conditions = definition.getSpecialRules().getCondition();
        this.specialRules = definition.getSpecialRules().getRules();
        this.playerCount = definition.getPlayerCount();
        this.numberOfRounds = definition.getNumberOfRounds();
        this.numberOfTables = definition.getNumberOfTables();
        this.finalsSeeding = definition.getFinals().getSeeding();
        this.finalsSeating = definition.getFinals().getSeating();
        this.finalsWinner = definition.getFinals().getWinner();
        this.roundsConfig = definition.getRounds() != null && !definition.getRounds().isEmpty();
        this.status = definition.getStatus().name();
    }

    public TournamentMetadata(TournamentDefinition definition, String player) {
        this(definition);
        this.registered = definition.hasPlayerRegistered(player);
        this.decksChosen = definition.hasPlayerChosenDecks(player);
    }
}
