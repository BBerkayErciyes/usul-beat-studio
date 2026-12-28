package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.Tempo;
import io.github.bberkayerciyes.usulbeat.catalog.TempoUnit;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

/** Body of POST /jobs. The defaults are those of the worker's command line. */
record CreateJobRequest(
    @NotNull @Schema(example = "roman-9-8-2223") String usulId,
    @NotNull @Valid TempoInput tempo,
    @DecimalMin("0") @DecimalMax("1") @Schema(defaultValue = "0.5") Double density,
    @DecimalMin("0") @DecimalMax("1") @Schema(defaultValue = "0.4") Double variation,
    @DecimalMin("0") @DecimalMax("1") @Schema(defaultValue = "0.5") Double groove,
    @Min(0)
        @Max(MAX_SEED)
        @Schema(description = "The server creates one if it is missing.", example = "1")
        Long seed,
    @Schema(
            description = "One of the offered kits. The default is in the list of kits.",
            example = "darbuka-deep")
        String kit,
    @Valid @Schema(description = "4/4 only. Without it the drum kit comes from the trap rules.")
        DrumsInput drums) {

  static final long MAX_SEED = 4_294_967_295L;

  /** There is no default unit, because 9/8 is often counted in eighth notes. */
  record TempoInput(
      @NotNull @Positive @Schema(example = "110") Integer bpm, @NotNull TempoUnit unit) {}

  /** A style belongs to learned drums only, and they need one. */
  record DrumsInput(@NotNull DrumSource source, @Schema(example = "rock") String style) {}

  JobParameters parameters() {
    return new JobParameters(
        usulId,
        new Tempo(tempo.bpm(), tempo.unit()),
        orDefault(density, 0.5),
        orDefault(variation, 0.4),
        orDefault(groove, 0.5));
  }

  private static double orDefault(Double value, double defaultValue) {
    // Adding zero turns -0.0 into 0.0.
    return (value == null ? defaultValue : value) + 0.0;
  }
}
