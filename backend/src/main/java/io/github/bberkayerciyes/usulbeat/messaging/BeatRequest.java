package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.UUID;

/** Content of beat.job.requested.v2. The tempo counts quarter notes. */
public record BeatRequest(
    UUID jobId,
    String usulId,
    double bpm,
    double density,
    double variation,
    double groove,
    long seed,
    String modelVersion) {}
