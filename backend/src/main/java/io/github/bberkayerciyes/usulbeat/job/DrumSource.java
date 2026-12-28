package io.github.bberkayerciyes.usulbeat.job;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.swagger.v3.oas.annotations.media.Schema;

@Schema(description = "trap: rules. learned: a trained model", enumAsRef = true)
enum DrumSource {
  @JsonProperty("trap")
  TRAP,
  @JsonProperty("learned")
  LEARNED
}
