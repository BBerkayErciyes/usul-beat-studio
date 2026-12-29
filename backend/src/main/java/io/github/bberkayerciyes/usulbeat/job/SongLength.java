package io.github.bberkayerciyes.usulbeat.job;

import com.fasterxml.jackson.annotation.JsonProperty;

/** A loop of the hook, or a song of about this many minutes. */
enum SongLength {
  @JsonProperty("loop")
  LOOP("loop"),
  @JsonProperty("2min")
  TWO_MINUTES("2min"),
  @JsonProperty("3min")
  THREE_MINUTES("3min"),
  @JsonProperty("4min")
  FOUR_MINUTES("4min");

  private final String value;

  SongLength(String value) {
    this.value = value;
  }

  /** As the contracts, the database and the file names write it. */
  String value() {
    return value;
  }

  static SongLength of(String value) {
    for (SongLength each : values()) {
      if (each.value.equals(value)) {
        return each;
      }
    }
    throw new IllegalArgumentException("unknown length");
  }
}
