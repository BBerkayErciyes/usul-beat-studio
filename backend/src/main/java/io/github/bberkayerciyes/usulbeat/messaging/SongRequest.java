package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;

/**
 * Content of beat.job.requested.v8 and beat.stems.requested.v3. A null tempo or key is chosen by
 * the seed, and stems need both. The layers are all of the style. With edited notes it is the
 * content of beat.render.requested.v4 and beat.stems.requested.v4.
 */
public record SongRequest(
    UUID jobId,
    String styleId,
    @Nullable Integer bpm,
    @Nullable String key,
    String length,
    long seed,
    String modelVersion,
    Map<String, String> layers,
    @Nullable JsonNode song) {}
