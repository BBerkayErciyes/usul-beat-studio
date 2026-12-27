package io.github.bberkayerciyes.usulbeat.catalog;

/** Notes per minute together with the note value that is counted. */
public record Tempo(int bpm, TempoUnit unit) {

  /** Exact for every tempo, because half of a whole number is exact in binary. */
  public double quarterNotesPerMinute() {
    return eighthNotesPerMinute() / 2.0;
  }

  long eighthNotesPerMinute() {
    return (long) bpm * unit.eighths();
  }
}
