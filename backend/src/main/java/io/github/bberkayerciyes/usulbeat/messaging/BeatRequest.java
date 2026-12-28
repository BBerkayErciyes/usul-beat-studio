package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Content of beat.job.requested.v4. The tempo counts quarter notes. */
public record BeatRequest(
    UUID jobId,
    String usulId,
    double bpm,
    double density,
    double variation,
    double groove,
    long seed,
    String modelVersion,
    String kit,
    @Nullable String mixPreset,
    @Nullable Drums drums) {

  /** Learned drums. Null: the trap rules, or a rhythm without a drum kit. */
  public record Drums(String style, String model) {}
}
