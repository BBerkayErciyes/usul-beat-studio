package io.github.bberkayerciyes.usulbeat.catalog;

import org.jspecify.annotations.Nullable;

/** What a beat sounds like, apart from its strokes: ids from sound/catalog.yaml. */
public record Sound(String kit, @Nullable String mixPreset) {}
