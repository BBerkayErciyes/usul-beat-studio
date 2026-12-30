package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.test.web.servlet.client.RestTestClient.ResponseSpec;

class JobApiTest extends BackendTest {

  @Test
  void theCatalogShowsTheStylesWithTheirTempoRange() {
    client
        .get()
        .uri("/api/v1/styles")
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.length()")
        .isEqualTo(7)
        .jsonPath("$[1].id")
        .isEqualTo("dark-atmos-draft")
        .jsonPath("$[1].tempo.min")
        .isEqualTo(136)
        .jsonPath("$[1].tempo.max")
        .isEqualTo(152)
        .jsonPath("$[1].mode")
        .isEqualTo("harmonic_minor");
  }

  @Test
  void createReturnsTheQueuedJobAndItsLocation() {
    var id = createJob();
    var job = job(id);
    assertThat(job.get("state").asString()).isEqualTo("QUEUED");
    assertThat(job.get("styleId").asString()).isEqualTo("dark-atmos-draft");
    assertThat(job.get("bpm").asInt()).isEqualTo(144);
    assertThat(job.get("key").asString()).isEqualTo("F");
    assertThat(job.get("length").asString()).isEqualTo("2min");
    assertThat(job.get("seed").asLong()).isEqualTo(7);
    assertThat(job.get("modelVersion").asString()).isEqualTo("song-v3");
    assertThat(job.get("artifacts").isEmpty()).isTrue();
    assertThat(count("outbox")).isEqualTo(1);

    post(VALID, null).expectHeader().valueMatches("Location", "/api/v1/jobs/[0-9a-f-]{36}");
  }

  @Test
  void tempoAndKeyAreUnknownUntilTheSongIsMadeWhenTheSeedDecides() {
    var job = job(createJob("{\"styleId\": \"hard-weight-draft\", \"length\": \"loop\"}"));
    assertThat(job.has("bpm")).isFalse();
    assertThat(job.has("key")).isFalse();
    assertThat(job.get("length").asString()).isEqualTo("loop");
  }

  @Test
  void missingSeedIsCreatedStoredAndReturned() {
    String noSeed = VALID.replace(", \"seed\": 7", "");
    long first = job(createJob(noSeed)).get("seed").asLong();
    long second = job(createJob(noSeed)).get("seed").asLong();
    assertThat(first).isBetween(0L, 4294967295L).isNotEqualTo(second);
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      value = {
        "\"dark-atmos-draft\"; \"waltz\"; UNKNOWN_STYLE",
        "\"dark-atmos-draft\"; null; INVALID_REQUEST",
        "\"bpm\": 144; \"bpm\": 135; TEMPO_OUT_OF_RANGE",
        "\"bpm\": 144; \"bpm\": 153; TEMPO_OUT_OF_RANGE",
        "\"bpm\": 144; \"bpm\": 144.5; INVALID_REQUEST",
        "\"bpm\": 144; \"bpm\": \"144\"; INVALID_REQUEST",
        "\"key\": \"F\"; \"key\": \"H\"; INVALID_REQUEST",
        "\"key\": \"F\"; \"key\": \"Fm\"; INVALID_REQUEST",
        "\"seed\": 7; \"seed\": -1; INVALID_REQUEST",
        "\"seed\": 7; \"seed\": 4294967296; INVALID_REQUEST",
        "\"seed\": 7; \"length\": \"5min\"; INVALID_REQUEST",
        "\"seed\": 7; \"bars\": 4; INVALID_REQUEST",
        "\"seed\": 7; \"seed\": 7, \"layers\": {\"flute\": \"off\"}; UNKNOWN_LAYER",
        "\"seed\": 7; \"seed\": 7, \"layers\": {\"kick\": \"snare-dry\"}; UNKNOWN_SOUND",
        "\"seed\": 7; \"seed\": 7, \"layers\": {\"808\": \"weight\"}; UNKNOWN_SOUND",
        "\"seed\": 7; \"seed\": 7, \"layers\": {\"rhythm\": \"off\"}; UNKNOWN_SOUND",
        "\"seed\": 7; \"seed\": 7, \"layers\": {\"rhythm\": \"cruise\"}; UNKNOWN_SOUND",
        "\"seed\": 7; \"seed\": 7, \"layers\": {\"kick\": null}; INVALID_REQUEST",
        "\"seed\": 7; \"seed\": 7, \"layers\": \"off\"; INVALID_REQUEST",
        "}; ; INVALID_REQUEST"
      })
  void invalidRequestIsAProblemWithACode(String part, String replacement, String code) {
    String body = VALID.replace(part, replacement == null ? "" : replacement);
    assertThat(body).isNotEqualTo(VALID);
    String problem =
        post(body, null)
            .expectStatus()
            .isBadRequest()
            .expectHeader()
            .contentType("application/problem+json")
            .expectBody(String.class)
            .returnResult()
            .getResponseBody();
    assertThat(json.readTree(problem).get("code").asString()).isEqualTo(code);
    assertThat(problem).doesNotContain("Exception", "java.", "bberkayerciyes", "tools.jackson");
    assertThat(count("job")).isZero();
    assertThat(count("outbox")).isZero();
  }

  @Test
  void onlyLayersThatAreNotOnAutoAreKept() {
    String chosen =
        VALID.replace(
            "}",
            ", \"layers\": {\"kick\": \"kick-boom\", \"pad\": \"auto\", \"rhythm\": \"dembow\"}}");
    var layers = job(createJob(chosen)).get("layers");
    assertThat(layers.size()).isEqualTo(2);
    assertThat(layers.get("rhythm").asString()).isEqualTo("dembow");
    assertThat(layers.get("kick").asString()).isEqualTo("kick-boom");

    var request = json.readTree(receiveRequest().getBody()).get("payload").get("layers");
    assertThat(request.size()).as("the message names every layer").isEqualTo(11);
    assertThat(request.get("pad").asString()).isEqualTo("auto");
  }

  @Test
  void aSongNeedsALayer() {
    var all =
        List.of("kick", "snare", "hats", "808", "pad", "atmosphere", "melody").stream()
            .map(layer -> "\"" + layer + "\": \"off\"")
            .collect(java.util.stream.Collectors.joining(", "));
    String silent = VALID.replace("}", ", \"layers\": {" + all + "}}");
    post(silent, null)
        .expectStatus()
        .isBadRequest()
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("NOTHING_TO_PLAY");
    post(silent.replace("}}", ", \"texture\": \"vinyl\"}}"), null).expectStatus().isAccepted();
  }

  @Test
  void validationErrorsNameTheField() {
    post(VALID.replace("\"F\"", "\"H\""), null)
        .expectBody()
        .jsonPath("$.errors[0].field")
        .isEqualTo("key");
  }

  @Test
  void sameIdempotencyKeyAndRequestGiveTheFirstJob() {
    String noSeed = VALID.replace(", \"seed\": 7", "");
    var first = body(post(noSeed, "key-1").expectStatus().isAccepted());
    // The defaults written out are the same request.
    var second =
        body(
            post(noSeed.replace("}", ", \"length\": \"2min\"}"), "key-1")
                .expectStatus()
                .isAccepted());
    assertThat(second.get("id")).isEqualTo(first.get("id"));
    assertThat(second.get("seed")).isEqualTo(first.get("seed"));
    assertThat(count("job")).isEqualTo(1);
    assertThat(count("outbox")).isEqualTo(1);
  }

  @Test
  void sameIdempotencyKeyWithADifferentRequestIsAnError() {
    post(VALID, "key-2").expectStatus().isAccepted();
    post(VALID.replace("144", "145"), "key-2")
        .expectStatus()
        .isEqualTo(422)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("IDEMPOTENCY_KEY_REUSED");
    post(VALID, "has space").expectStatus().isBadRequest();
    assertThat(count("job")).isEqualTo(1);
  }

  @Test
  void parallelRequestsNeverPassTheLimit() throws Exception {
    Callable<Integer> create =
        () -> post(VALID, null).returnResult(String.class).getStatus().value();
    List<Integer> statuses;
    try (var pool = Executors.newFixedThreadPool(8)) {
      statuses =
          pool.invokeAll(java.util.Collections.nCopies(8, create)).stream()
              .map(future -> future.resultNow())
              .toList();
    }
    assertThat(statuses).filteredOn(status -> status == 202).hasSize(3);
    assertThat(statuses).filteredOn(status -> status == 429).hasSize(5);
    assertThat(count("job")).isEqualTo(3);
    post(VALID, null).expectHeader().valueEquals("Retry-After", "5");
  }

  @Test
  void repeatedKeyIsAnsweredEvenAboveTheLimit() {
    post(VALID, "key-3").expectStatus().isAccepted();
    createJob();
    createJob();
    post(VALID, null).expectStatus().isEqualTo(429);
    post(VALID, "key-3").expectStatus().isAccepted();
  }

  @Test
  void finishedJobsDoNotCountForTheLimit() {
    createJob();
    createJob();
    UUID third = createJob();
    sendFailed(third, "INTERNAL_ERROR", "x");
    awaitState(third, "FAILED");
    createJob();
  }

  @Test
  void listIsPagedAndNewestFirst() {
    UUID first = createJob();
    UUID second = createJob();
    UUID third = createJob();
    client
        .get()
        .uri(JOBS + "?size=2")
        .exchange()
        .expectBody()
        .jsonPath("$.items[0].id")
        .isEqualTo(third.toString())
        .jsonPath("$.items[1].id")
        .isEqualTo(second.toString())
        .jsonPath("$.totalItems")
        .isEqualTo(3)
        .jsonPath("$.totalPages")
        .isEqualTo(2);
    client
        .get()
        .uri(JOBS + "?size=2&page=1")
        .exchange()
        .expectBody()
        .jsonPath("$.items[0].id")
        .isEqualTo(first.toString());
    client
        .get()
        .uri(JOBS + "?state=COMPLETED")
        .exchange()
        .expectBody()
        .jsonPath("$.totalItems")
        .isEqualTo(0);
    for (String wrong : List.of("?size=0", "?size=101", "?page=-1", "?state=DONE", "?page=x")) {
      client.get().uri(JOBS + wrong).exchange().expectStatus().isBadRequest();
    }
  }

  @Test
  void unknownJobIsNotFound() {
    String missing = JOBS + "/" + UUID.randomUUID();
    for (String path : List.of("", "/events", "/artifacts/midi")) {
      client
          .get()
          .uri(missing + path)
          .exchange()
          .expectStatus()
          .isNotFound()
          .expectBody()
          .jsonPath("$.code")
          .isEqualTo("JOB_NOT_FOUND");
    }
    client.get().uri(JOBS + "/not-a-uuid").exchange().expectStatus().isBadRequest();
  }

  private ResponseSpec post(String body, String key) {
    var request = client.post().uri(JOBS).header("Content-Type", "application/json");
    if (key != null) {
      request = request.header("Idempotency-Key", key);
    }
    return request.body(body).exchange();
  }

  private tools.jackson.databind.JsonNode body(ResponseSpec response) {
    return json.readTree(response.expectBody().returnResult().getResponseBody());
  }
}
