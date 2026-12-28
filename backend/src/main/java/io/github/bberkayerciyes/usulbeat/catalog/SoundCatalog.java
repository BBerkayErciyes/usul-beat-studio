package io.github.bberkayerciyes.usulbeat.catalog;

import io.github.bberkayerciyes.usulbeat.catalog.MixPreset.PresetStroke;
import io.github.bberkayerciyes.usulbeat.catalog.MixPreset.Shelf;
import io.github.bberkayerciyes.usulbeat.catalog.MixPreset.Tail;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

/**
 * Reads sound/catalog.yaml, which the build packs into the application. The worker checks the
 * values of the file. The rules are in docs/adr/0011.
 */
@Component
public class SoundCatalog {

  private final Map<String, Kit> kits = new LinkedHashMap<>();
  private final String defaultKit;
  private final MixPreset defaultPreset;
  private final String drumModel;
  private final List<String> drumStyles;

  /** offered: for new beats. presets: beats with trap drums get a mix preset. */
  public record Kit(String id, boolean offered, boolean presets) {}

  SoundCatalog() throws IOException {
    Map<String, Object> file;
    try (InputStream input = new ClassPathResource("sound/catalog.yaml").getInputStream()) {
      file = new Yaml(new SafeConstructor(new LoaderOptions())).load(input);
    }
    for (Object entry : (List<?>) file.get("kits")) {
      Map<?, ?> kit = (Map<?, ?>) entry;
      String id = (String) kit.get("id");
      kits.put(id, new Kit(id, (Boolean) kit.get("offered"), (Boolean) kit.get("presets")));
    }
    defaultKit = (String) file.get("default_kit");
    defaultPreset =
        ((List<?>) file.get("presets"))
            .stream()
                .map(entry -> (Map<?, ?>) entry)
                .filter(entry -> entry.get("id").equals(file.get("default_preset")))
                .map(SoundCatalog::preset)
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("the default preset does not exist"));
    Map<?, ?> drums =
        ((List<?>) file.get("drum_models"))
            .stream()
                .map(entry -> (Map<?, ?>) entry)
                .filter(entry -> (Boolean) entry.get("offered"))
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("no drum model is offered"));
    drumModel = (String) drums.get("id");
    drumStyles = ((List<?>) drums.get("styles")).stream().map(String.class::cast).toList();
    if (!isOffered(defaultKit)) {
      throw new IllegalStateException("the default kit is not offered");
    }
  }

  public Collection<Kit> kits() {
    return List.copyOf(kits.values());
  }

  public String defaultKit() {
    return defaultKit;
  }

  public MixPreset defaultPreset() {
    return defaultPreset;
  }

  /** The styles of learned drums that new beats can have. */
  public List<String> drumStyles() {
    return drumStyles;
  }

  /** Learned drums for a new beat in one of the styles of {@link #drumStyles}. */
  public LearnedDrums drums(String style) {
    return new LearnedDrums(style, drumModel);
  }

  public boolean isOffered(String kit) {
    return kits.containsKey(kit) && kits.get(kit).offered();
  }

  /** The sound of a new beat. */
  public Sound soundFor(Usul usul, String kit) {
    boolean mixed = usul.hasTrapLayer() && kits.get(kit).presets();
    return new Sound(kit, mixed ? defaultPreset.id() : null);
  }

  /** An edit keeps the preset of its beat, unless the new kit has none or the beat had none. */
  public Sound soundAfterChange(Usul usul, Sound before, String kit) {
    if (kit.equals(before.kit())) {
      return before;
    }
    Sound fresh = soundFor(usul, kit);
    boolean keeps = fresh.mixPreset() != null && before.mixPreset() != null;
    return keeps ? new Sound(kit, before.mixPreset()) : fresh;
  }

  private static MixPreset preset(Map<?, ?> entry) {
    List<PresetStroke> strokes = new ArrayList<>();
    ((Map<?, ?>) entry.get("strokes"))
        .forEach((stroke, content) -> {
          Map<?, ?> values = (Map<?, ?>) content;
          Map<?, ?> shelf = (Map<?, ?>) values.get("shelf");
          Map<?, ?> tail = (Map<?, ?>) values.get("tail");
          strokes.add(
              new PresetStroke(
                  (String) stroke,
                  number(values, "gain_db"),
                  shelf == null ? null : new Shelf(number(shelf, "hz"), number(shelf, "gain_db")),
                  tail == null
                      ? null
                      : new Tail(number(tail, "hold_ms"), number(tail, "decay_ms"))));
        });
    return new MixPreset(
        (String) entry.get("id"), number(entry, "darbuka_semitones"), List.copyOf(strokes));
  }

  private static double number(Map<?, ?> values, String name) {
    return values.get(name) instanceof Number number ? number.doubleValue() : 0;
  }
}
