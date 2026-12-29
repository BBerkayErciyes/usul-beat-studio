package io.github.bberkayerciyes.usulbeat.catalog;

import java.io.IOException;
import java.io.InputStream;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

/**
 * Reads the style files in styles/, which the build packs into the application. The worker's tests
 * check them against their schema, so this class only reads what the API shows. A style can extend
 * another one and takes what it does not say from there.
 */
@Component
public class StyleCatalog {

  private static final String FILES = "classpath:styles/*.yaml";

  private final Map<String, Style> styles = new TreeMap<>();

  StyleCatalog() throws IOException {
    Map<String, Map<String, Object>> files = new HashMap<>();
    for (Resource file : new PathMatchingResourcePatternResolver().getResources(FILES)) {
      files.put(file.getFilename().replaceFirst("\\.yaml$", ""), read(file));
    }
    for (String id : files.keySet()) {
      styles.put(id, toStyle(id, files));
    }
    if (styles.isEmpty()) {
      throw new IllegalStateException("no style in " + FILES);
    }
  }

  public Collection<Style> all() {
    return List.copyOf(styles.values());
  }

  public Optional<Style> find(String id) {
    return Optional.ofNullable(styles.get(id));
  }

  private static Map<String, Object> read(Resource file) throws IOException {
    try (InputStream input = file.getInputStream()) {
      return new Yaml(new SafeConstructor(new LoaderOptions())).load(input);
    }
  }

  private static Style toStyle(String id, Map<String, Map<String, Object>> files) {
    Map<String, Object> own = files.get(id);
    Map<?, ?> tempo = (Map<?, ?>) inherited(own, "tempo", files);
    Map<?, ?> harmony = (Map<?, ?>) inherited(own, "harmony", files);
    return new Style(
        id,
        (String) own.get("name"),
        new Style.TempoRange((Integer) tempo.get("min"), (Integer) tempo.get("max")),
        (String) harmony.get("mode"),
        layers((Map<?, ?>) inherited(own, "choices", files)));
  }

  /** In the order of the file. */
  private static List<Style.Layer> layers(Map<?, ?> choices) {
    return choices.entrySet().stream()
        .map(layer ->
            new Style.Layer(
                (String) layer.getKey(),
                ((List<?>) layer.getValue()).stream().map(String.class::cast).toList()))
        .toList();
  }

  private static Object inherited(
      Map<String, Object> style, String key, Map<String, Map<String, Object>> files) {
    Object value = style.get(key);
    if (value != null) {
      return value;
    }
    Map<String, Object> base = files.get((String) style.get("extends"));
    if (base == null) {
      throw new IllegalStateException("a style without " + key);
    }
    return inherited(base, key, files);
  }
}
