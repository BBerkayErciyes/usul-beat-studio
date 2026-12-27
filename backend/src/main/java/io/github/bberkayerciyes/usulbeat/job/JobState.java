package io.github.bberkayerciyes.usulbeat.job;

/** The order is the order of a normal run. {@link JobTransitions} compares it. */
enum JobState {
  QUEUED,
  GENERATING,
  RENDERING,
  COMPLETED,
  FAILED;

  boolean isTerminal() {
    return this == COMPLETED || this == FAILED;
  }
}
