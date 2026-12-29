package io.github.bberkayerciyes.usulbeat.job;

import org.jspecify.annotations.Nullable;

/** What was asked for, except the seed. A null tempo or key is chosen by the seed. */
record SongSettings(
    String styleId, @Nullable Integer bpm, @Nullable String key, SongLength length) {}
