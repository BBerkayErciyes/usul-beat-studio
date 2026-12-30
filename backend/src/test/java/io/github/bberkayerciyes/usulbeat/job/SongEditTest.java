package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import com.networknt.schema.InputFormat;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.dialect.Dialects;
import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.client.RestTestClient.ResponseSpec;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

class SongEditTest extends BackendTest {

  private static final Path CONTRACTS = Path.of("../contracts");

  @Test
  void anEditIsANewSongWithItsNotes() throws IOException {
    UUID original = completed();
    JsonNode before = job(original);
    JsonNode notes = notes();
    UUID edited = accepted(edit(original, notes, "one"));
    assertThat(accepted(edit(original, notes, "one"))).as("the same key").isEqualTo(edited);

    assertThat(edited).isNotEqualTo(original);
    assertThat(job(original)).as("the original").isEqualTo(before);
    assertThat(job(edited).get("parentId").asString()).isEqualTo(original.toString());
    assertThat(job(edited).get("seed").asLong()).isEqualTo(7);
    assertThat(read(edited + "/song").toString()).as("also the order").isEqualTo(notes.toString());
    client.get().uri(JOBS + "/" + original + "/song").exchange().expectStatus().isNotFound();

    JsonNode message = message("beat.render.requested.v4");
    assertThat(message.get("jobId").asString()).isEqualTo(edited.toString());
    assertThat(message.get("payload").get("song").toString()).isEqualTo(notes.toString());
    assertThat(rabbit.receive(REQUESTS, 300)).as("asked once").isNull();
  }

  @Test
  void anEditCanBeEditedAndHasStems() throws IOException {
    UUID edited = accepted(edit(completed(), notes(), null));
    message("beat.render.requested.v4");
    complete(edited);
    client.post().uri(JOBS + "/" + edited + "/stems").exchange().expectStatus().isAccepted();
    assertThat(message("beat.stems.requested.v4").get("payload").get("song").toString())
        .isEqualTo(notes().toString());
    UUID next = accepted(edit(edited, notes(), null));
    assertThat(job(next).get("parentId").asString()).isEqualTo(edited.toString());
  }

  @Test
  void anEditedSongCannotBeRated() throws IOException {
    UUID edited = accepted(edit(completed(), notes(), null));
    complete(edited);
    client
        .put()
        .uri(JOBS + "/" + edited + "/rating")
        .header("Content-Type", "application/json")
        .body("{\"liked\": true}")
        .exchange()
        .expectStatus()
        .isEqualTo(409);
  }

  @Test
  void wrongNotesAndUnfinishedSongsAreRefused() throws IOException {
    UUID original = completed();
    ObjectNode wrong = (ObjectNode) notes();
    ((ObjectNode) wrong.get("beat")).put("bpm", 145);
    edit(original, wrong, null).expectStatus().isBadRequest();
    client
        .post()
        .uri(JOBS + "/" + original + "/edits")
        .header("Content-Type", "application/json")
        .body("{}")
        .exchange()
        .expectStatus()
        .isBadRequest();
    edit(createJob(), notes(), null).expectStatus().isEqualTo(409);
    edit(UUID.randomUUID(), notes(), null).expectStatus().isNotFound();
    assertThat(count("song_edit")).isZero();
  }

  private UUID completed() {
    UUID id = createJob();
    receiveRequest();
    complete(id);
    return id;
  }

  private void complete(UUID id) {
    sendCompleted(UUID.randomUUID(), id, 100, 200, 300L);
    awaitState(id, "COMPLETED");
  }

  private JsonNode notes() throws IOException {
    Path example = CONTRACTS.resolve("examples/beat.render.requested.v4/valid/song.json");
    return json.readTree(Files.readString(example)).get("payload").get("song");
  }

  private ResponseSpec edit(UUID id, JsonNode song, String key) {
    var request =
        client.post().uri(JOBS + "/" + id + "/edits").header("Content-Type", "application/json");
    if (key != null) {
      request = request.header("Idempotency-Key", key);
    }
    return request.body("{\"song\": " + song + "}").exchange();
  }

  private UUID accepted(ResponseSpec answer) {
    byte[] body = answer.expectStatus().isAccepted().expectBody().returnResult().getResponseBody();
    return UUID.fromString(json.readTree(body).get("id").asString());
  }

  private JsonNode read(String path) {
    return json.readTree(
        client
            .get()
            .uri(JOBS + "/" + path)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody()
            .returnResult()
            .getResponseBody());
  }

  private JsonNode message(String type) throws IOException {
    String body = new String(receiveRequest().getBody(), StandardCharsets.UTF_8);
    String schema = Files.readString(CONTRACTS.resolve("schemas/" + type + ".schema.json"));
    assertThat(
            SchemaRegistry.withDialect(Dialects.getDraft202012())
                .getSchema(schema, InputFormat.JSON)
                .validate(body, InputFormat.JSON))
        .isEmpty();
    return json.readTree(body);
  }
}
