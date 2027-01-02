package io.github.bberkayerciyes.usulbeat.library;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.Map;

/** The content of lyrics.json, which stands beside the recipe of a saved song. */
record Lyrics(
    @NotNull
        @Schema(allowableValues = {"calm", "normal", "dense"})
        @Pattern(regexp = "calm|normal|dense")
        String flow,
    @NotNull @Size(max = 200) @Schema(description = "By the number of the section, from 0.")
        Map<String, @NotNull @Valid LyricsPart> parts) {

  record LyricsPart(
      @NotNull @Size(max = 100) @Schema(description = "What the page called the section.")
          String title,
      @NotNull @Size(max = 10_000) @Schema(description = "One line for each bar.") String text,
      @NotNull
          @Schema(allowableValues = {"AABB", "ABAB", "AAAA"})
          @Pattern(regexp = "AABB|ABAB|AAAA")
          String scheme) {}
}
