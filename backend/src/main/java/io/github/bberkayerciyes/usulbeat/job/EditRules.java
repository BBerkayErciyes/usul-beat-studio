package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.Usul;
import io.github.bberkayerciyes.usulbeat.messaging.BeatEdit;
import io.github.bberkayerciyes.usulbeat.messaging.BeatEdit.Control;
import io.github.bberkayerciyes.usulbeat.messaging.BeatEdit.Event;
import io.github.bberkayerciyes.usulbeat.messaging.BeatEdit.Stroke;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;

/**
 * Rules for an edited beat that depend on more than one value. The worker checks them again, see
 * usul_worker/beat/edit.py.
 */
final class EditRules {

  private static final int BARS = 8;
  private static final int WHOLE_NOTE = 4 * 480;
  private static final int GRID = 20;
  private static final int MIN_DISTANCE = 2;

  private EditRules() {}

  private record Place(Stroke stroke, int gridTick) {}

  /** Empty if the edit fits the usul. Otherwise a sentence for the client. */
  static Optional<String> problem(BeatEdit edit, Usul usul) {
    int length = BARS * barTicks(usul);
    Set<Stroke> muted = EnumSet.noneOf(Stroke.class);
    Set<Stroke> listed = EnumSet.noneOf(Stroke.class);
    if (!isHalfStep(edit.mix().darbukaSemitones())) {
      return Optional.of("darbukaSemitones must be a multiple of 0.5.");
    }
    for (Control control : edit.mix().strokes()) {
      if (!listed.add(control.stroke())) {
        return Optional.of("The mix has %s twice.".formatted(control.stroke()));
      }
      if (!isHalfStep(control.gainDb()) || !isHalfStep(control.semitones())) {
        return Optional.of("gainDb and semitones must be multiples of 0.5.");
      }
      if (control.muted()) {
        muted.add(control.stroke());
      }
    }

    Set<Place> places = new HashSet<>();
    Map<Stroke, TreeSet<Integer>> ticks = new EnumMap<>(Stroke.class);
    for (Event event : edit.events()) {
      if (event.gridTick() >= length || event.gridTick() % GRID != 0) {
        return Optional.of(
            "gridTick %d is no place in %s. It has %d ticks in steps of %d."
                .formatted(event.gridTick(), usul.id(), length, GRID));
      }
      if (!event.stroke().isDarbuka() && !usul.hasTrapLayer()) {
        return Optional.of("%s has no %s.".formatted(usul.id(), event.stroke()));
      }
      int tick = Math.floorMod(event.gridTick() + event.offset(), length);
      if (!places.add(new Place(event.stroke(), event.gridTick()))
          || !ticks.computeIfAbsent(event.stroke(), key -> new TreeSet<>()).add(tick)) {
        return Optional.of("%s is twice at tick %d.".formatted(event.stroke(), event.gridTick()));
      }
    }
    if (muted.containsAll(ticks.keySet())) {
      return Optional.of("Every instrument is muted.");
    }
    for (var entry : ticks.entrySet()) {
      int previous = entry.getValue().last() - length;
      for (int tick : entry.getValue()) {
        if (tick - previous < MIN_DISTANCE) {
          return Optional.of(
              "Two hits of %s are less than %d ticks apart."
                  .formatted(entry.getKey(), MIN_DISTANCE));
        }
        previous = tick;
      }
    }
    return Optional.empty();
  }

  private static int barTicks(Usul usul) {
    List<Integer> meter = List.of(usul.meter().split("/")).stream().map(Integer::valueOf).toList();
    return meter.getFirst() * WHOLE_NOTE / meter.getLast();
  }

  private static boolean isHalfStep(double value) {
    return value * 2 == Math.rint(value * 2);
  }
}
