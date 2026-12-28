package io.github.bberkayerciyes.usulbeat.catalog;

import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** How a darbuka is mixed with trap drums. */
@Schema(
    description =
        "Mix of a darbuka with trap drums. Strokes that are not listed are neutral. The sound"
            + " controls of a beat are added to it.")
public record MixPreset(String id, double darbukaSemitones, List<PresetStroke> strokes) {

  public record PresetStroke(
      String stroke, double gainDb, @Nullable Shelf shelf, @Nullable Tail tail) {}

  @Schema(description = "High frequencies change by gainDb, by half of it at hz.")
  public record Shelf(double hz, double gainDb) {}

  @Schema(
      description = "After holdMs the sound fades out faster, by a factor of e in every decayMs.")
  public record Tail(double holdMs, double decayMs) {}
}
