package io.github.bberkayerciyes.usulbeat.messaging;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Locale;
import org.jspecify.annotations.Nullable;

/**
 * The strokes, the sound controls and the kit of an edited beat. The API and the database use the
 * same JSON for it.
 */
public record BeatEdit(
    @NotNull @Size(min = 1, max = MAX_EVENTS) List<@NotNull @Valid Event> events,
    @NotNull @Valid Mix mix,
    @Schema(description = "One of the offered kits. Without it the beat keeps its kit.")
        @Nullable String kit) {

  public static final int MAX_EVENTS = 1024;

  @Schema(name = "BeatEvent", description = "One stroke. It sounds at gridTick + offset.")
  public record Event(
      @NotNull
          @Min(0)
          @Max(17260)
          @Schema(
              description =
                  "Place on the grid, a multiple of 20. A quarter note has 480 ticks, so 16th notes"
                      + " are 120 ticks apart.",
              example = "480")
          Integer gridTick,
      @NotNull @Min(-59) @Max(59) @Schema(description = "Timing away from the grid", example = "0")
          Integer offset,
      @NotNull Stroke stroke,
      @NotNull Role role,
      @NotNull @Min(1) @Max(127) @Schema(example = "100") Integer velocity) {}

  @Schema(
      name = "BeatMix",
      description = "Sound controls. Strokes that are not listed are neutral.")
  public record Mix(
      @NotNull
          @DecimalMin("-6")
          @DecimalMax("6")
          @Schema(description = "Tuning of the whole darbuka, in half steps", example = "0")
          Double darbukaSemitones,
      @NotNull @Size(max = 8) List<@NotNull @Valid Control> strokes) {}

  @Schema(name = "StrokeMix")
  public record Control(
      @NotNull Stroke stroke,
      @NotNull
          @DecimalMin("-24")
          @DecimalMax("6")
          @Schema(description = "Added to the level of the kit, in half steps", example = "0")
          Double gainDb,
      @NotNull
          @DecimalMin("-6")
          @DecimalMax("6")
          @Schema(description = "Tuning, in half steps", example = "0")
          Double semitones,
      @NotNull @Schema(description = "Left out of the MIDI and the WAV file") Boolean muted) {}

  @Schema(name = "Stroke", enumAsRef = true)
  public enum Stroke {
    @JsonProperty("dum")
    DUM,
    @JsonProperty("tek")
    TEK,
    @JsonProperty("ka")
    KA,
    @JsonProperty("kick")
    KICK,
    @JsonProperty("snare")
    SNARE,
    @JsonProperty("clap")
    CLAP,
    @JsonProperty("closed_hat")
    CLOSED_HAT,
    @JsonProperty("open_hat")
    OPEN_HAT;

    public boolean isDarbuka() {
      return this == DUM || this == TEK || this == KA;
    }

    /** The name in the API. */
    @Override
    public String toString() {
      return name().toLowerCase(Locale.ROOT);
    }
  }

  @Schema(name = "Role", description = "user: added by a person", enumAsRef = true)
  public enum Role {
    @JsonProperty("anchor")
    ANCHOR,
    @JsonProperty("optional")
    OPTIONAL,
    @JsonProperty("fill")
    FILL,
    @JsonProperty("user")
    USER
  }
}
