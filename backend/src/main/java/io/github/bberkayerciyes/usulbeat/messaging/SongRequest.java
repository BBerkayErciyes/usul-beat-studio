package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Content of beat.job.requested.v5. A null tempo or key is chosen by the seed. */
public record SongRequest(
    UUID jobId,
    String styleId,
    @Nullable Integer bpm,
    @Nullable String key,
    String length,
    long seed,
    String modelVersion) {}
