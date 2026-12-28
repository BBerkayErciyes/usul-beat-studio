package io.github.bberkayerciyes.usulbeat.catalog;

import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;

/** What a client needs to know about a playable template. The strokes stay in the template file. */
public record Usul(
    String id,
    String name,
    int version,
    String meter,
    List<Integer> grouping,
    TempoRange tempo,
    boolean verifiedByMusician,
    @Schema(
            description =
                "Styles of the learned drums. Empty for a rhythm without a drum kit, which only 4/4"
                    + " has.")
        List<String> drumStyles) {

  /** The worker adds a drum kit to this meter only. */
  public boolean hasTrapLayer() {
    return hasDrumKit(meter);
  }

  static boolean hasDrumKit(String meter) {
    return "4/4".equals(meter);
  }

  public record TempoRange(TempoUnit unit, int min, int max) {

    public boolean contains(Tempo tempo) {
      long eighths = tempo.eighthNotesPerMinute();
      return new Tempo(min, unit).eighthNotesPerMinute() <= eighths
          && eighths <= new Tempo(max, unit).eighthNotesPerMinute();
    }
  }
}
