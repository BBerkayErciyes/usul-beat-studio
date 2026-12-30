package io.github.bberkayerciyes.usulbeat.library;

import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;

/**
 * Everything that is needed to make a song again. Layers that are missing are on auto. An edited
 * song has its notes, in the form of beat.render.requested.v4.
 */
public record Recipe(
    UUID jobId,
    String styleId,
    int bpm,
    String key,
    String length,
    long seed,
    String modelVersion,
    Map<String, String> layers,
    @Nullable JsonNode song) {}
