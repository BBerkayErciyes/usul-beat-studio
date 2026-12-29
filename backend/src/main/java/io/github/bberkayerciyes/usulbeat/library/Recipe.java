package io.github.bberkayerciyes.usulbeat.library;

import java.util.Map;
import java.util.UUID;

/** Everything that is needed to make a song again. Layers that are missing are on auto. */
public record Recipe(
    UUID jobId,
    String styleId,
    int bpm,
    String key,
    String length,
    long seed,
    String modelVersion,
    Map<String, String> layers) {}
