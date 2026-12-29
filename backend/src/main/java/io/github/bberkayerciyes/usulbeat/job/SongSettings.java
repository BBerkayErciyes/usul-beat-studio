package io.github.bberkayerciyes.usulbeat.job;

import java.util.Map;
import java.util.TreeMap;
import org.jspecify.annotations.Nullable;

/**
 * What was asked for, except the seed. A null tempo or key is chosen by the seed. The layers are
 * only those that are not on auto, in a fixed order.
 */
record SongSettings(
    String styleId,
    @Nullable Integer bpm,
    @Nullable String key,
    SongLength length,
    Map<String, String> layers) {

  static final String AUTO = "auto";
  static final String OFF = "off";

  SongSettings {
    var chosen = new TreeMap<>(layers);
    chosen.values().removeIf(AUTO::equals);
    layers = java.util.Collections.unmodifiableMap(chosen);
  }

  SongSettings with(int usedBpm, String usedKey) {
    return new SongSettings(styleId, usedBpm, usedKey, length, layers);
  }
}
