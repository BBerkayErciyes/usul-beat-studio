package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import com.networknt.schema.InputFormat;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.dialect.Dialects;
import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.amqp.core.Message;
import org.springframework.test.web.servlet.client.RestTestClient.ResponseSpec;
import tools.jackson.databind.JsonNode;

class EditApiTest extends BackendTest {

  private static final String EDIT =
      """
      {"events": [
        {"gridTick": 0, "offset": 0, "stroke": "dum", "role": "anchor", "velocity": 112},
        {"gridTick": 960, "offset": -4, "stroke": "tek", "role": "user", "velocity": 90}
      ], "mix": {"darbukaSemitones": -1.5, "strokes": [
        {"stroke": "tek", "gainDb": 3, "semitones": 0.5, "muted": false}]}}
      """;
  private static final String FOUR_FOUR =
      """
      {"usulId": "darbuka-4-4-maqsum", "tempo": {"bpm": 95, "unit": "quarter"}, "seed": 7}
      """;

  @Test
  void editBecomesANewJobWithItsParent() throws Exception {
    UUID parent = completed(VALID);
    JsonNode before = job(parent);
    receiveRequest();

    JsonNode child = body(post(parent, EDIT, null).expectStatus().isAccepted());
    assertThat(child.get("parentId").asString()).isEqualTo(parent.toString());
    assertThat(child.get("state").asString()).isEqualTo("QUEUED");
    assertThat(child.get("seed")).isEqualTo(before.get("seed"));
    assertThat(child.get("tempo")).isEqualTo(before.get("tempo"));
    assertThat(child.get("editable").asBoolean()).isTrue();
    assertThat(job(parent)).isEqualTo(before);
    assertThat(before.has("parentId")).isFalse();

    Message message = receiveRequest();
    assertThat(message.getMessageProperties().getType()).isEqualTo("beat.render.requested.v3");
    String text = new String(message.getBody(), StandardCharsets.UTF_8);
    String schema =
        Files.readString(Path.of("../contracts/schemas/beat.render.requested.v3.schema.json"));
    assertThat(
            SchemaRegistry.withDialect(Dialects.getDraft202012())
                .getSchema(schema, InputFormat.JSON)
                .validate(text, InputFormat.JSON))
        .isEmpty();
    JsonNode payload = json.readTree(text).get("payload");
    assertThat(payload.get("parentJobId").asString()).isEqualTo(parent.toString());
    assertThat(payload.get("events").get(1).get("offset").asInt()).isEqualTo(-4);
    assertThat(payload.get("mix").get("darbukaSemitones").asDouble()).isEqualTo(-1.5);

    // It is never generated, so the worker skips one state.
    UUID id = UUID.fromString(child.get("id").asString());
    sendProgress(id, "RENDERING", 1);
    awaitState(id, "RENDERING");
    sendCompleted(UUID.randomUUID(), id, 1, 2);
    awaitState(id, "COMPLETED");
    post(id, EDIT, null).expectStatus().isAccepted();
  }

  @Test
  void savedEditCanBeReadAgain() {
    UUID parent = completed(VALID);
    UUID child = id(post(parent, EDIT, null));
    JsonNode saved = body(client.get().uri(JOBS + "/" + child + "/edit").exchange());
    assertThat(saved.get("events")).isEqualTo(json.readTree(EDIT).get("events"));
    assertThat(saved.get("mix").get("strokes").get(0).get("gainDb").asDouble()).isEqualTo(3);
    get(parent, "/edit").expectStatus().isNotFound();
    get(UUID.randomUUID(), "/edit").expectStatus().isNotFound();
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      value = {
        "\"gridTick\": 960; \"gridTick\": 970; INVALID_EDIT",
        "\"gridTick\": 960; \"gridTick\": 17280; INVALID_REQUEST",
        "\"gridTick\": 960; \"gridTick\": -20; INVALID_REQUEST",
        "\"gridTick\": 960; \"gridTick\": 960.5; INVALID_REQUEST",
        "\"offset\": -4; \"offset\": -60; INVALID_REQUEST",
        "\"velocity\": 90; \"velocity\": 0; INVALID_REQUEST",
        "\"velocity\": 90; \"velocity\": 128; INVALID_REQUEST",
        "\"velocity\": 90; \"velocity\": null; INVALID_REQUEST",
        "\"stroke\": \"dum\"; \"stroke\": \"cowbell\"; INVALID_REQUEST",
        "\"stroke\": \"dum\"; \"stroke\": \"kick\"; INVALID_EDIT",
        "\"role\": \"user\"; \"role\": \"ghost\"; INVALID_REQUEST",
        "\"darbukaSemitones\": -1.5; \"darbukaSemitones\": -1.4; INVALID_EDIT",
        "\"darbukaSemitones\": -1.5; \"darbukaSemitones\": -6.5; INVALID_REQUEST",
        "\"gainDb\": 3; \"gainDb\": 7; INVALID_REQUEST",
        "\"gainDb\": 3; \"solo\": true, \"gainDb\": 3; INVALID_REQUEST",
      })
  void wrongEditsAreRefused(String part, String replacement, String code) {
    UUID parent = completed(VALID);
    assertThat(EDIT).contains(part);
    JsonNode problem =
        body(post(parent, EDIT.replace(part, replacement), null).expectStatus().isBadRequest());
    assertThat(problem.get("code").asString()).isEqualTo(code);
    assertThat(problem.toString()).doesNotContain("java.", "Exception", ".null");
    assertThat(count("job")).isEqualTo(1);
    assertThat(count("outbox")).isEqualTo(1);
    assertThat(count("job_edit")).isZero();
  }

  @Test
  void duplicatesNearHitsAndSilenceAreRefused() {
    UUID parent = completed(VALID);
    for (String events :
        List.of(
            hit(0, 0) + "," + hit(0, 5),
            hit(0, 40) + "," + hit(40, 0),
            hit(0, -1) + "," + hit(17260, 19),
            hit(0, 0) + "," + hit(17260, 19),
            "")) {
      post(parent, edit(events, ""), null).expectStatus().isBadRequest();
    }
    String muted = "{\"stroke\": \"tek\", \"gainDb\": 0, \"semitones\": 0, \"muted\": true}";
    assertThat(body(post(parent, edit(hit(0, 0), muted), null)).get("detail").asString())
        .contains("muted");
    post(parent, edit(hit(0, 0), muted + "," + muted), null).expectStatus().isBadRequest();
    post(parent, edit(hit(0, -59) + "," + hit(17260, 0), ""), null).expectStatus().isAccepted();
  }

  @Test
  void trapDrumsAreAllowedInFourFourAndItsLoopIsShorter() {
    UUID parent = completed(FOUR_FOUR);
    String kick = hit(15340, 0).replace("tek", "kick");
    post(parent, edit(kick, ""), null).expectStatus().isAccepted();
    post(parent, edit(kick.replace("15340", "15360"), ""), null).expectStatus().isBadRequest();
  }

  @Test
  void numberOfEventsIsLimited() {
    UUID parent = completed(FOUR_FOUR);
    List<String> strokes = List.of("dum", "tek");
    List<String> events =
        IntStream.range(0, 1025)
            .mapToObj(i -> hit(20 * (i / 2), 0).replace("tek", strokes.get(i % 2)))
            .toList();
    post(parent, edit(String.join(",", events), ""), null).expectStatus().isBadRequest();
    post(parent, edit(String.join(",", events.subList(0, 1024)), ""), null)
        .expectStatus()
        .isAccepted();
  }

  @Test
  void aLongListOfMistakesGivesAShortAnswer() {
    UUID parent = completed(VALID);
    String events =
        IntStream.range(0, 100)
            .mapToObj(i -> hit(20 * i, 0).replace(": 100}", ": 0}"))
            .collect(Collectors.joining(","));
    assertThat(body(post(parent, edit(events, ""), null)).get("errors").size()).isEqualTo(20);
  }

  @Test
  void onlyCompletedBeatsOfThisModelVersionCanBeEdited() {
    UUID open = createJob();
    assertThat(body(post(open, EDIT, null).expectStatus().isEqualTo(409)).get("code").asString())
        .isEqualTo("BEAT_NOT_READY");
    UUID old = completed(VALID);
    jdbc.sql("UPDATE job SET model_version = 'rule-v0' WHERE id = ?").param(old).update();
    assertThat(job(old).get("editable").asBoolean()).isFalse();
    assertThat(body(post(old, EDIT, null).expectStatus().isEqualTo(409)).get("code").asString())
        .isEqualTo("MODEL_VERSION_CHANGED");
    post(UUID.randomUUID(), EDIT, null).expectStatus().isNotFound();
  }

  @Test
  void repeatedSaveGivesTheSameBeat() {
    UUID parent = completed(VALID);
    UUID first = id(post(parent, EDIT, "save-1"));
    // The same request in another order of fields.
    String again = EDIT.replace("\"gridTick\": 0, \"offset\": 0", "\"offset\": 0, \"gridTick\": 0");
    assertThat(id(post(parent, again, "save-1"))).isEqualTo(first);
    post(parent, EDIT.replace("112", "111"), "save-1").expectStatus().isEqualTo(422);
    post(first, EDIT, "save-1").expectStatus().isEqualTo(422);
    assertThat(count("job")).isEqualTo(2);
    assertThat(count("outbox")).isEqualTo(2);
  }

  @Test
  void editsCountForTheLimitOfActiveJobs() throws Exception {
    UUID parent = completed(VALID);
    Callable<Integer> save =
        () -> post(parent, EDIT, null).returnResult(String.class).getStatus().value();
    List<Integer> statuses;
    try (var pool = Executors.newFixedThreadPool(6)) {
      statuses =
          pool.invokeAll(Collections.nCopies(6, save)).stream()
              .map(future -> future.resultNow())
              .toList();
    }
    assertThat(statuses).filteredOn(status -> status == 202).hasSize(3);
    assertThat(statuses).filteredOn(status -> status == 429).hasSize(3);
  }

  @Test
  void refusedRenderRequestFailsTheJob() {
    UUID parent = completed(VALID);
    receiveRequest();
    UUID child = id(post(parent, EDIT, null));
    rabbit.execute(channel -> {
      com.rabbitmq.client.GetResponse delivery = null;
      for (int i = 0; delivery == null && i < 5000; i++) {
        delivery = channel.basicGet(REQUESTS, false);
      }
      channel.basicReject(delivery.getEnvelope().getDeliveryTag(), false);
      return null;
    });
    awaitState(child, "FAILED");
    assertThat(job(child).get("error").get("code").asString()).isEqualTo("MESSAGE_REJECTED");
    get(child, "/edit").expectStatus().isOk();
  }

  private UUID completed(String request) {
    UUID id = createJob(request);
    sendCompleted(UUID.randomUUID(), id, 1, 2);
    awaitState(id, "COMPLETED");
    return id;
  }

  private static String hit(int gridTick, int offset) {
    return """
    {"gridTick": %d, "offset": %d, "stroke": "tek", "role": "user", "velocity": 100}\
    """
        .formatted(gridTick, offset);
  }

  private static String edit(String events, String strokes) {
    return "{\"events\": [%s], \"mix\": {\"darbukaSemitones\": 0, \"strokes\": [%s]}}"
        .formatted(events, strokes);
  }

  private ResponseSpec post(UUID parent, String body, String key) {
    var request =
        client
            .post()
            .uri(JOBS + "/" + parent + "/edits")
            .header("Content-Type", "application/json");
    if (key != null) {
      request = request.header("Idempotency-Key", key);
    }
    return request.body(body).exchange();
  }

  private ResponseSpec get(UUID id, String path) {
    return client.get().uri(JOBS + "/" + id + path).exchange();
  }

  private UUID id(ResponseSpec response) {
    return UUID.fromString(body(response.expectStatus().isAccepted()).get("id").asString());
  }

  private JsonNode body(ResponseSpec response) {
    return json.readTree(response.expectBody().returnResult().getResponseBody());
  }
}
