package io.github.bberkayerciyes.usulbeat;

import static org.awaitility.Awaitility.await;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Runs the whole backend. The test plays the worker: it reads requests and sends events. */
@SpringBootTest(
    webEnvironment = WebEnvironment.RANDOM_PORT,
    properties = {
      "spring.testcontainers.beans.startup=parallel",
      "usul.jobs.max-active=3",
      "usul.jobs.watchdog-interval=1h",
      "usul.jobs.stream-heartbeat=300ms",
      "usul.jobs.cleanup-interval=200ms",
      "usul.library.directory=target/saved-songs",
      "usul.messaging.max-attempts=2",
      "usul.messaging.retry-min=100ms",
      "usul.messaging.retry-max=100ms",
      "usul.messaging.outbox-interval=100ms"
    })
@AutoConfigureRestTestClient
@Import(Infrastructure.class)
public abstract class BackendTest {

  protected static final String JOBS = "/api/v1/jobs";
  protected static final String REQUESTS = "usul.worker.requests";
  protected static final String SHA = "ab".repeat(32);
  protected static final String VALID =
      """
      {"styleId": "dark-atmos-draft", "bpm": 144, "key": "F", "seed": 7}
      """;

  @Autowired protected RestTestClient client;
  @Autowired protected JdbcClient jdbc;
  @Autowired protected RabbitTemplate rabbit;
  @Autowired protected JsonMapper json;
  @Autowired private AmqpAdmin admin;

  private final JsonMapper nullsKept = JsonMapper.builder().build();

  @BeforeEach
  void startEmpty() {
    jdbc.sql("TRUNCATE job, job_edit, song_edit, outbox, inbox, dead_letter, rating").update();
    admin.purgeQueue(REQUESTS);
  }

  protected UUID createJob() {
    return createJob(VALID);
  }

  protected UUID createJob(String body) {
    byte[] response =
        client
            .post()
            .uri(JOBS)
            .header("Content-Type", "application/json")
            .body(body)
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody()
            .returnResult()
            .getResponseBody();
    return UUID.fromString(json.readTree(response).get("id").asString());
  }

  protected JsonNode job(UUID id) {
    byte[] body =
        client.get().uri(JOBS + "/" + id).exchange().expectBody().returnResult().getResponseBody();
    return json.readTree(body);
  }

  protected void awaitState(UUID id, String state) {
    await()
        .atMost(Duration.ofSeconds(10))
        .until(() -> job(id).get("state").asString().equals(state));
  }

  protected Message receiveRequest() {
    Message message = rabbit.receive(REQUESTS, 5000);
    if (message == null) {
      throw new AssertionError("no request arrived");
    }
    return message;
  }

  protected void sendProgress(UUID jobId, String state, int attempt) {
    send(
        "beat.job.progressed.v1",
        UUID.randomUUID(),
        jobId,
        Map.of("state", state, "attempt", attempt));
  }

  /** A finished song: no second loop. */
  protected void sendCompleted(UUID messageId, UUID jobId, long midiSize, long wavSize) {
    sendCompleted(messageId, jobId, midiSize, wavSize, null);
  }

  protected void sendCompleted(
      UUID messageId, UUID jobId, long midiSize, long wavSize, Long loopSize) {
    Map<String, Object> artifacts = new HashMap<>();
    artifacts.put("midi", artifact(jobId, "beat.mid", "audio/midi", midiSize));
    artifacts.put("wav", artifact(jobId, "beat.wav", "audio/wav", wavSize));
    artifacts.put(
        "loop", loopSize == null ? null : artifact(jobId, "loop.wav", "audio/wav", loopSize));
    send(
        "beat.job.completed.v3",
        messageId,
        jobId,
        Map.of(
            "seed", 7, "modelVersion", "song-v3", "bpm", 144, "key", "F", "artifacts", artifacts));
  }

  protected void sendFailed(UUID jobId, String code, String text) {
    send(
        "beat.job.failed.v1",
        UUID.randomUUID(),
        jobId,
        Map.of("errorCode", code, "message", text, "attempts", 1));
  }

  protected void send(String type, UUID messageId, UUID jobId, Map<String, ?> payload) {
    // The mapper leaves out null values, and a loop that does not exist must be sent as null.
    byte[] body =
        nullsKept.writeValueAsBytes(
            Map.of(
                "messageId",
                messageId.toString(),
                "type",
                type,
                "occurredAt",
                "2026-01-15T10:00:00Z",
                "jobId",
                jobId.toString(),
                "payload",
                payload));
    rabbit.send("usul.messages", type, MessageBuilder.withBody(body).build());
  }

  protected long count(String table) {
    return jdbc.sql("SELECT count(*) FROM " + table).query(Long.class).single();
  }

  protected List<String> deadLetterReasons() {
    return jdbc.sql("SELECT reason FROM dead_letter ORDER BY id").query(String.class).list();
  }

  protected static Map<String, Object> artifact(UUID jobId, String name, String type, long size) {
    return Map.of(
        "key", "jobs/" + jobId + "/" + name, "contentType", type, "sizeBytes", size, "sha256", SHA);
  }
}
