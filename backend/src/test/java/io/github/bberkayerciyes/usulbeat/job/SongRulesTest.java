package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** The same examples as the worker: what one side refuses, the other refuses too. */
class SongRulesTest {

  private static final Path EXAMPLES =
      Path.of("..", "contracts", "examples", "beat.render.requested.v4");
  private static final JsonMapper JSON = JsonMapper.builder().build();

  @ParameterizedTest
  @MethodSource
  void acceptsWhatFits(Path example) throws IOException {
    assertThatCode(() -> check(payload(example))).doesNotThrowAnyException();
  }

  static Stream<Path> acceptsWhatFits() throws IOException {
    return files("valid");
  }

  @ParameterizedTest
  @MethodSource
  void refusesWhatDoesNot(Path example) throws IOException {
    JsonNode payload = payload(example);
    assertThatThrownBy(() -> check(payload)).isInstanceOf(ApiException.class);
  }

  static Stream<Path> refusesWhatDoesNot() throws IOException {
    return Stream.concat(files("invalid"), files("against-rules"));
  }

  @Test
  void refusesTooManyNotes() throws IOException {
    JsonNode payload = payload(EXAMPLES.resolve("valid/loop.json"));
    ObjectNode part = (ObjectNode) payload.get("song").get("song").get("parts").get(0);
    ArrayNode hats = ((ObjectNode) part.get("tracks")).putArray("hats");
    for (int tick = 0; tick < SongRules.MAX_NOTES; tick++) {
      hats.add(JSON.readTree("[" + tick + ", 1, 0, 90, \"closed_hat\", false, 0]"));
    }
    assertThatThrownBy(() -> check(payload)).hasMessageContaining("more than");
  }

  @Test
  void tempoKeyAndLengthBelongToTheSong() throws IOException {
    JsonNode payload = payload(EXAMPLES.resolve("valid/loop.json"));
    JsonNode song = payload.get("song");
    for (SongSettings other :
        List.of(
            new SongSettings("x", 145, "F", SongLength.LOOP, Map.of()),
            new SongSettings("x", 144, "G", SongLength.LOOP, Map.of()),
            new SongSettings("x", 144, "F", SongLength.TWO_MINUTES, Map.of()))) {
      assertThatThrownBy(() -> SongRules.check(song, other)).isInstanceOf(ApiException.class);
    }
  }

  @Test
  void anythingThatIsNotASongIsRefusedAndNotAnError() {
    for (String text : List.of("null", "1", "[]", "{}", "\"song\"")) {
      assertThatThrownBy(() ->
              SongRules.check(
                  JSON.readTree(text), new SongSettings("x", 144, "F", SongLength.LOOP, Map.of())))
          .isInstanceOf(ApiException.class);
    }
  }

  private static void check(JsonNode payload) {
    SongRules.check(
        payload.get("song"),
        new SongSettings(
            payload.get("styleId").asString(),
            payload.get("bpm").asInt(),
            payload.get("key").asString(),
            SongLength.of(payload.get("length").asString()),
            Map.of()));
  }

  private static JsonNode payload(Path example) throws IOException {
    return JSON.readTree(Files.readString(example)).get("payload");
  }

  private static Stream<Path> files(String kind) throws IOException {
    try (Stream<Path> files = Files.list(EXAMPLES.resolve(kind))) {
      List<Path> all = files.sorted().toList();
      assertThat(all).isNotEmpty();
      return all.stream();
    }
  }
}
