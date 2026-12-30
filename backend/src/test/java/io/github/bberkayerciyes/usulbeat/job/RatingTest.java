package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.client.RestTestClient.ResponseSpec;
import tools.jackson.databind.JsonNode;

class RatingTest extends BackendTest {

  private static final String RATINGS = "/api/v1/ratings";

  @Test
  void aRatingKeepsTheRecipeAndOutlivesTheJob() {
    UUID id = completed(VALID.replace("}", ", \"layers\": {\"pad\": \"off\"}}"));
    rate(id, "{\"liked\": true}").expectStatus().isNoContent();
    jdbc.sql("DELETE FROM job WHERE id = ?").param(id).update();

    JsonNode rating = read(RATINGS).get(0);
    assertThat(rating.get("jobId").asString()).isEqualTo(id.toString());
    assertThat(rating.get("liked").asBoolean()).isTrue();
    assertThat(rating.get("styleId").asString()).isEqualTo("dark-atmos-draft");
    assertThat(rating.get("bpm").asInt()).isEqualTo(144);
    assertThat(rating.get("key").asString()).isEqualTo("F");
    assertThat(rating.get("length").asString()).isEqualTo("2min");
    assertThat(rating.get("seed").asLong()).isEqualTo(7);
    assertThat(rating.get("modelVersion").asString()).isEqualTo("song-v3");
    assertThat(rating.get("layers").get("pad").asString()).isEqualTo("off");
  }

  @Test
  void anotherRatingReplacesTheFirstAndItCanBeTakenBack() {
    UUID id = completed(VALID);
    rate(id, "{\"liked\": true}").expectStatus().isNoContent();
    rate(id, "{\"liked\": false}").expectStatus().isNoContent();
    assertThat(read(RATINGS).size()).isEqualTo(1);
    assertThat(read(RATINGS).get(0).get("liked").asBoolean()).isFalse();

    client.delete().uri(path(id)).exchange().expectStatus().isNoContent();
    client.delete().uri(path(id)).exchange().expectStatus().isNoContent();
    assertThat(read(RATINGS).isEmpty()).isTrue();
  }

  @Test
  void onlyACompletedSongCanBeRated() {
    rate(createJob(), "{\"liked\": true}").expectStatus().isEqualTo(409);
    rate(UUID.randomUUID(), "{\"liked\": true}").expectStatus().isNotFound();
    rate(completed(VALID), "{}").expectStatus().isBadRequest();
    assertThat(read(RATINGS).isEmpty()).isTrue();
  }

  @Test
  void theExportIsAFile() {
    rate(completed(VALID), "{\"liked\": false}").expectStatus().isNoContent();
    client
        .get()
        .uri(RATINGS + "/export")
        .exchange()
        .expectStatus()
        .isOk()
        .expectHeader()
        .valueEquals("Content-Disposition", "attachment; filename=\"ratings.json\"");
    JsonNode file = read(RATINGS + "/export");
    assertThat(file.get("formatVersion").asInt()).isEqualTo(1);
    assertThat(file.get("ratings").size()).isEqualTo(1);
  }

  private UUID completed(String body) {
    UUID id = createJob(body);
    sendCompleted(UUID.randomUUID(), id, 100, 200, 300L);
    awaitState(id, "COMPLETED");
    return id;
  }

  private static String path(UUID id) {
    return JOBS + "/" + id + "/rating";
  }

  private ResponseSpec rate(UUID id, String body) {
    return client
        .put()
        .uri(path(id))
        .header("Content-Type", "application/json")
        .body(body)
        .exchange();
  }

  private JsonNode read(String path) {
    return json.readTree(
        client.get().uri(path).exchange().expectBody().returnResult().getResponseBody());
  }
}
