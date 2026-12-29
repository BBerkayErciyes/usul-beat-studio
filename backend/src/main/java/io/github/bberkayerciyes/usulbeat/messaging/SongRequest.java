package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Content of beat.job.requested.v7 and beat.stems.requested.v2. A null tempo or key is chosen by
 * the seed, and stems need both. The layers are all of the style.
 */
public record SongRequest(
    UUID jobId,
    String styleId,
    @Nullable Integer bpm,
    @Nullable String key,
    String length,
    long seed,
    String modelVersion,
    Map<String, String> layers) {}
