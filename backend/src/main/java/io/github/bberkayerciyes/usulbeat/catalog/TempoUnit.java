package io.github.bberkayerciyes.usulbeat.catalog;

import com.fasterxml.jackson.annotation.JsonProperty;

/** The note value that a tempo counts. */
public enum TempoUnit {
  @JsonProperty("quarter")
  QUARTER(2),
  @JsonProperty("eighth")
  EIGHTH(1);

  private final int eighths;

  TempoUnit(int eighths) {
    this.eighths = eighths;
  }

  int eighths() {
    return eighths;
  }

  public String label() {
    return name().toLowerCase(java.util.Locale.ROOT);
  }
}
