package io.github.bberkayerciyes.usulbeat.catalog;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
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
 * Reads the templates in usul/, which the build packs into the application. The worker's tests
 * check them against their schema, so this class only reads what the API shows.
 */
@Component
public class UsulCatalog {

  private static final String TEMPLATES = "classpath:usul/templates/*.yaml";

  private final Map<String, Usul> usuls = new TreeMap<>();

  UsulCatalog(SoundCatalog sounds) throws IOException {
    for (Resource file : new PathMatchingResourcePatternResolver().getResources(TEMPLATES)) {
      Map<String, Object> template = read(file);
      // Format 1 has no version field. It only describes a bar and cannot be played.
      if (template.containsKey("format_version")) {
        Usul usul = toUsul(file, template, sounds.drumStyles());
        usuls.put(usul.id(), usul);
      }
    }
    if (usuls.isEmpty()) {
      throw new IllegalStateException("no playable usul template in " + TEMPLATES);
    }
  }

  public Collection<Usul> all() {
    return List.copyOf(usuls.values());
  }

  public Optional<Usul> find(String id) {
    return Optional.ofNullable(usuls.get(id));
  }

  private static Map<String, Object> read(Resource file) throws IOException {
    try (InputStream input = file.getInputStream()) {
      return new Yaml(new SafeConstructor(new LoaderOptions())).load(input);
    }
  }

  private static Usul toUsul(Resource file, Map<String, Object> template, List<String> drumStyles) {
    if (!Integer.valueOf(2).equals(template.get("format_version"))) {
      throw new IllegalStateException(file.getFilename() + " has an unknown format_version");
    }
    Map<?, ?> tempo = (Map<?, ?>) template.get("tempo");
    return new Usul(
        file.getFilename().replaceFirst("\\.yaml$", ""),
        (String) template.get("name"),
        (Integer) template.get("version"),
        (String) template.get("meter"),
        Arrays.stream(((List<?>) template.get("grouping")).toArray())
            .map(Integer.class::cast)
            .toList(),
        new Usul.TempoRange(
            TempoUnit.valueOf(((String) tempo.get("unit")).toUpperCase(Locale.ROOT)),
            (Integer) tempo.get("min"),
            (Integer) tempo.get("max")),
        (Boolean) template.get("verified_by_musician"),
        Usul.hasDrumKit((String) template.get("meter")) ? drumStyles : List.of());
  }
}
