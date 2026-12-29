package io.github.bberkayerciyes.usulbeat.job;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.util.Map;

/** Body of POST /jobs. Without a tempo, a key or a seed, the seed decides or one is made. */
record CreateJobRequest(
    @NotNull @Schema(example = "dark-atmos-draft") String styleId,
    @Schema(
            description = "Quarter notes per minute, inside the range of the style.",
            example = "144")
        Integer bpm,
    @Pattern(regexp = KEYS)
        @Schema(description = "Tonic. The mode belongs to the style.", example = "F#")
        String key,
    @Schema(defaultValue = "2min") SongLength length,
    @Min(0)
        @Max(MAX_SEED)
        @Schema(description = "The server creates one if it is missing.", example = "1")
        Long seed,
    @Schema(
            description =
                "For each layer \"auto\", \"off\" or one of the sounds that the style offers. A layer"
                    + " that is missing is on auto.",
            example = "{\"kick\": \"kick-boom\", \"pad\": \"off\"}")
        Map<@NotNull String, @NotNull String> layers) {

  static final long MAX_SEED = 4_294_967_295L;
  static final String KEYS = "C|C#|D|D#|E|F|F#|G|G#|A|A#|B";

  SongSettings settings() {
    return new SongSettings(
        styleId,
        bpm,
        key,
        length == null ? SongLength.TWO_MINUTES : length,
        layers == null ? Map.of() : layers);
  }
}
