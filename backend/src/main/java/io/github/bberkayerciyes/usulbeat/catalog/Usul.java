package io.github.bberkayerciyes.usulbeat.catalog;

import java.util.List;

/** What a client needs to know about a playable template. The strokes stay in the template file. */
public record Usul(
    String id,
    String name,
    int version,
    String meter,
    List<Integer> grouping,
    TempoRange tempo,
    boolean verifiedByMusician) {

  public record TempoRange(TempoUnit unit, int min, int max) {

    public boolean contains(Tempo tempo) {
      long eighths = tempo.eighthNotesPerMinute();
      return new Tempo(min, unit).eighthNotesPerMinute() <= eighths
          && eighths <= new Tempo(max, unit).eighthNotesPerMinute();
    }
  }
}
