package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import com.networknt.schema.InputFormat;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.dialect.Dialects;
import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.test.web.servlet.client.RestTestClient.ResponseSpec;
import tools.jackson.databind.JsonNode;

/** Kit and mix preset of new and edited beats. */
class SoundApiTest extends BackendTest {

  @ParameterizedTest
  @CsvSource({
    "roman-9-8-2223, , darbuka-deep, ",
    "roman-9-8-2223, darbuka-dry, darbuka-dry, ",
    "darbuka-4-4-maqsum, , darbuka-deep, trap-v3-1",
    "darbuka-4-4-maqsum, darbuka-dry, darbuka-dry, trap-v3-1",
    "darbuka-4-4-maqsum, synth-metal, synth-metal, ",
  })
  void newBeatsGetTheirKitAndPreset(String usul, String chosen, String kit, String preset)
      throws Exception {
    JsonNode job = job(createJob(request(usul, chosen)));
    assertThat(job.get("kit").asString()).isEqualTo(kit);
    assertThat(text(job, "mixPreset")).isEqualTo(preset);

    String message = new String(receiveRequest().getBody(), StandardCharsets.UTF_8);
    assertFits("beat.job.requested.v3", message);
    JsonNode payload = json.readTree(message).get("payload");
    assertThat(payload.get("kit").asString()).isEqualTo(kit);
    assertThat(text(payload, "mixPreset")).isEqualTo(preset);
  }

  @ParameterizedTest
  @CsvSource({"synth-basic", "synth-clay", "../darbuka-deep"})
  void kitsThatAreNotOfferedAreRefused(String kit) {
    JsonNode problem =
        body(
            client
                .post()
                .uri(JOBS)
                .header("Content-Type", "application/json")
                .body(request("roman-9-8-2223", kit))
                .exchange()
                .expectStatus()
                .isBadRequest());
    assertThat(problem.get("code").asString()).isEqualTo("UNKNOWN_KIT");
    assertThat(problem.get("detail").asString()).endsWith("darbuka-dry, darbuka-deep, synth-metal");
    assertThat(count("job")).isZero();
  }

  @ParameterizedTest
  @CsvSource({
    // Kit and preset of the beat, chosen kit, kit and preset of the edit.
    "darbuka-deep, trap-v3-1, , darbuka-deep, trap-v3-1",
    "darbuka-deep, trap-v1-1, darbuka-dry, darbuka-dry, trap-v1-1",
    "darbuka-deep, trap-v3-1, synth-metal, synth-metal, ",
    "synth-metal, , darbuka-deep, darbuka-deep, trap-v3-1",
    "synth-basic, , , synth-basic, ",
    "synth-basic, , synth-basic, synth-basic, ",
    "synth-basic, , darbuka-deep, darbuka-deep, trap-v3-1",
  })
  void editsKeepOrChangeTheKit(
      String before, String presetBefore, String chosen, String kit, String preset) {
    UUID parent = completed("darbuka-4-4-maqsum");
    setSound(parent, before, presetBefore);
    receiveRequest();

    JsonNode child = body(edit(parent, chosen).expectStatus().isAccepted());
    assertThat(child.get("kit").asString()).isEqualTo(kit);
    assertThat(text(child, "mixPreset")).isEqualTo(preset);
    String message = new String(receiveRequest().getBody(), StandardCharsets.UTF_8);
    assertFits("beat.render.requested.v2", message);
    JsonNode payload = json.readTree(message).get("payload");
    assertThat(payload.get("kit").asString()).isEqualTo(kit);
    assertThat(text(payload, "mixPreset")).isEqualTo(preset);

    JsonNode saved =
        body(client.get().uri(JOBS + "/" + child.get("id").asString() + "/edit").exchange());
    assertThat(text(saved, "kit")).isEqualTo(chosen);
  }

  @Test
  void editsInNineEightNeverGetAPreset() {
    UUID parent = completed("roman-9-8-2223");
    JsonNode child = body(edit(parent, "darbuka-dry").expectStatus().isAccepted());
    assertThat(child.get("kit").asString()).isEqualTo("darbuka-dry");
    assertThat(child.has("mixPreset")).isFalse();
  }

  @Test
  void anEditCannotGoToAKitThatIsNotOffered() {
    UUID parent = completed("roman-9-8-2223");
    JsonNode problem = body(edit(parent, "synth-basic").expectStatus().isBadRequest());
    assertThat(problem.get("code").asString()).isEqualTo("UNKNOWN_KIT");
  }

  @Test
  void theSameKeyWithAnotherKitIsRefused() {
    for (var expected : new int[][] {{0, 202}, {0, 202}, {1, 422}}) {
      client
          .post()
          .uri(JOBS)
          .header("Content-Type", "application/json")
          .header("Idempotency-Key", "kit-1")
          .body(request("roman-9-8-2223", expected[0] == 0 ? "darbuka-dry" : "synth-metal"))
          .exchange()
          .expectStatus()
          .isEqualTo(expected[1]);
    }
    assertThat(count("job")).isEqualTo(1);
  }

  private void setSound(UUID job, String kit, String preset) {
    jdbc.sql("UPDATE job SET kit = ?, mix_preset = ? WHERE id = ?")
        .params(kit, preset, job)
        .update();
  }

  private UUID completed(String usul) {
    UUID id = createJob(request(usul, null));
    sendCompleted(UUID.randomUUID(), id, 1, 2);
    awaitState(id, "COMPLETED");
    return id;
  }

  private ResponseSpec edit(UUID parent, String kit) {
    String hit =
        "{\"gridTick\": 0, \"offset\": 0, \"stroke\": \"dum\", \"role\": \"anchor\","
            + " \"velocity\": 112}";
    return client
        .post()
        .uri(JOBS + "/" + parent + "/edits")
        .header("Content-Type", "application/json")
        .body(
            "{\"events\": [%s], \"mix\": {\"darbukaSemitones\": 0, \"strokes\": []}%s}"
                .formatted(hit, kit == null ? "" : ", \"kit\": \"" + kit + "\""))
        .exchange();
  }

  private static String request(String usul, String kit) {
    return """
    {"usulId": "%s", "tempo": {"bpm": 95, "unit": "quarter"}, "seed": 7%s}
    """
        .formatted(usul, kit == null ? "" : ", \"kit\": \"" + kit + "\"");
  }

  private static String text(JsonNode node, String field) {
    return node.hasNonNull(field) ? node.get(field).asString() : null;
  }

  private static void assertFits(String message, String text) {
    try {
      String schema = Files.readString(Path.of("../contracts/schemas/" + message + ".schema.json"));
      assertThat(
              SchemaRegistry.withDialect(Dialects.getDraft202012())
                  .getSchema(schema, InputFormat.JSON)
                  .validate(text, InputFormat.JSON))
          .isEmpty();
    } catch (java.io.IOException e) {
      throw new java.io.UncheckedIOException(e);
    }
  }

  private JsonNode body(ResponseSpec response) {
    return json.readTree(response.expectBody().returnResult().getResponseBody());
  }
}
