package io.github.bberkayerciyes.usulbeat.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.networknt.schema.InputFormat;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.dialect.Dialects;
import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

class MessagingTest extends BackendTest {

  @Autowired private OutboxPublisher publisher;
  @Autowired private TransactionTemplate transaction;
  @Autowired private ApplicationContext context;

  @Test
  void requestFitsTheContract() throws Exception {
    UUID id =
        createJob(
            """
            {"styleId": "hard-weight-draft", "bpm": 172, "key": "F#", "length": "3min",
             "seed": 4294967295}
            """);
    var payload = payloadThatFits(id);
    assertThat(payload.get("styleId").asString()).isEqualTo("hard-weight-draft");
    assertThat(payload.get("bpm").asInt()).isEqualTo(172);
    assertThat(payload.get("key").asString()).isEqualTo("F#");
    assertThat(payload.get("length").asString()).isEqualTo("3min");
    assertThat(payload.get("seed").asLong()).isEqualTo(4294967295L);
    assertThat(payload.get("modelVersion").asString()).isEqualTo("song-v2");
  }

  @Test
  void requestAsksWithNullForWhatTheSeedChooses() throws Exception {
    var payload = payloadThatFits(createJob("{\"styleId\": \"dark-atmos-draft\"}"));
    assertThat(payload.get("bpm").isNull()).isTrue();
    assertThat(payload.get("key").isNull()).isTrue();
  }

  private JsonNode payloadThatFits(UUID id) throws Exception {
    Message message = receiveRequest();
    String body = new String(message.getBody(), java.nio.charset.StandardCharsets.UTF_8);
    String schema =
        Files.readString(Path.of("../contracts/schemas/beat.job.requested.v5.schema.json"));
    assertThat(
            SchemaRegistry.withDialect(Dialects.getDraft202012())
                .getSchema(schema, InputFormat.JSON)
                .validate(body, InputFormat.JSON))
        .isEmpty();
    assertThat(message.getMessageProperties().getCorrelationId()).isEqualTo(id.toString());
    assertThat(message.getMessageProperties().getMessageId())
        .isEqualTo(json.readTree(body).get("messageId").asString());
    return json.readTree(body).get("payload");
  }

  @Test
  void rowIsMarkedAsSentAfterTheConfirm() {
    createJob();
    await().until(() -> unsent() == 0);
    receiveRequest();
    assertThat(rabbit.receive(REQUESTS, 300)).as("sent once").isNull();
  }

  @Test
  void messageWithoutAQueueIsNotMarkedAsSent() {
    insertOutboxRow("no.such.type");
    publisher.publishPending();
    assertThat(unsent()).isEqualTo(1);
  }

  @Test
  void rowLockedByAnotherInstanceIsSkipped() {
    transaction.executeWithoutResult(status -> {
      // Not committed, so no publisher can take it. SKIP LOCKED must not wait for it either.
      insertOutboxRow("beat.job.requested.v5");
      CompletableFuture.runAsync(publisher::publishPending).orTimeout(3, TimeUnit.SECONDS).join();
      assertThat(unsent()).isEqualTo(1);
    });
    await().until(() -> unsent() == 0);
  }

  /** Two publishers at the same time must send every row exactly once. */
  @Test
  void parallelPublishersDoNotSendTwice() {
    for (int i = 0; i < 40; i++) {
      insertOutboxRow("beat.job.requested.v5");
    }
    var second = context.getAutowireCapableBeanFactory().createBean(OutboxPublisher.class);
    var runs =
        List.of(publisher, second, publisher, second).stream()
            .map(each -> CompletableFuture.runAsync(each::publishPending))
            .toList();
    runs.forEach(CompletableFuture::join);
    await().until(() -> unsent() == 0);
    var ids = new java.util.ArrayList<String>();
    for (Message message = rabbit.receive(REQUESTS, 1000);
        message != null;
        message = rabbit.receive(REQUESTS, 300)) {
      ids.add(message.getMessageProperties().getMessageId());
    }
    assertThat(ids).hasSize(40).doesNotHaveDuplicates();
  }

  @Test
  void progressOfAJobWhoseSeedChoosesTheTempoIsSaved() {
    UUID id = createJob("{\"styleId\": \"dark-atmos-draft\"}");
    sendProgress(id, "GENERATING", 1);
    awaitEventsHandled(1);
    assertThat(job(id).get("state").asString()).isEqualTo("GENERATING");
  }

  @Test
  void duplicateEventChangesTheJobOnce() {
    UUID id = createJob();
    UUID messageId = UUID.randomUUID();
    sendCompleted(messageId, id, 1, 2);
    // Without this wait the progress can arrive first, because channels differ.
    awaitEventsHandled(1);
    sendCompleted(messageId, id, 1, 2);
    sendProgress(id, "GENERATING", 1);
    awaitEventsHandled(2);
    assertThat(job(id).get("state").asString()).isEqualTo("COMPLETED");
    assertThat(job(id).get("version").asLong()).isEqualTo(2);
  }

  @Test
  void eventForAnUnknownJobIsDropped() {
    sendProgress(UUID.randomUUID(), "GENERATING", 1);
    awaitEventsHandled(1);
    assertThat(count("dead_letter")).isZero();
  }

  @Test
  void invalidEventsGoToTheDeadLetterQueueAndLeaveTheJobOpen() {
    UUID id = createJob();
    send("beat.job.progressed.v1", UUID.randomUUID(), id, Map.of("state", "DONE", "attempt", 1));
    rabbit.send(
        "usul.messages",
        "beat.job.failed.v1",
        MessageBuilder.withBody(new byte[] {0, (byte) 0xff, 1}).build());
    // Artifact keys of another job.
    var foreign = UUID.randomUUID();
    Map<String, Object> file = Map.of("contentType", "audio/midi", "sizeBytes", 1, "sha256", SHA);
    Map<String, Object> artifacts = new java.util.HashMap<>();
    artifacts.put("midi", keyed(file, "jobs/" + foreign + "/beat.mid", "audio/midi"));
    artifacts.put("wav", keyed(file, "jobs/" + foreign + "/beat.wav", "audio/wav"));
    artifacts.put("loop", keyed(file, "jobs/" + foreign + "/loop.wav", "audio/wav"));
    artifacts.put("stems", keyed(file, "jobs/" + foreign + "/stems.zip", "application/zip"));
    send(
        "beat.job.completed.v2",
        UUID.randomUUID(),
        id,
        Map.of(
            "seed", 7, "modelVersion", "song-v2", "bpm", 144, "key", "F", "artifacts", artifacts));
    await()
        .atMost(Duration.ofSeconds(10))
        .untilAsserted(() -> assertThat(deadLetterReasons()).containsOnly("rejected").hasSize(3));
    assertThat(job(id).get("state").asString()).isEqualTo("QUEUED");
  }

  @Test
  void refusedRequestFailsTheJob() {
    UUID id = createJob();
    rabbit.execute(channel -> {
      var delivery = awaitDelivery(channel);
      channel.basicReject(delivery.getEnvelope().getDeliveryTag(), false);
      return null;
    });
    awaitState(id, "FAILED");
    assertThat(job(id).get("error").get("code").asString()).isEqualTo("MESSAGE_REJECTED");
  }

  /** max-attempts is 2 in tests. The channel closes without an answer, as in a crash. */
  @Test
  void requestThatIsNeverSettledFailsTheJob() {
    UUID id = createJob();
    for (int attempt = 1; attempt <= 2; attempt++) {
      int expected = attempt;
      rabbit.execute(channel -> {
        var delivery = awaitDelivery(channel);
        Object count =
            delivery.getProps().getHeaders() == null
                ? null
                : delivery.getProps().getHeaders().get("x-delivery-count");
        assertThat(count == null ? 0 : ((Number) count).intValue()).isEqualTo(expected - 1);
        channel.basicReject(delivery.getEnvelope().getDeliveryTag(), true);
        return null;
      });
    }
    awaitState(id, "FAILED");
    assertThat(job(id).get("error").get("code").asString()).isEqualTo("WORKER_CRASHED");
    assertThat(deadLetterReasons()).containsExactly("delivery_limit");
  }

  @Test
  void internalTextOfAWorkerErrorIsStoredButNotReturned() {
    UUID id = createJob();
    sendFailed(id, "STORAGE_FAILED", "cannot reach seaweedfs:8333");
    awaitState(id, "FAILED");
    assertThat(job(id).toString()).contains("STORAGE_FAILED").doesNotContain("seaweedfs");
    assertThat(jdbc.sql("SELECT error_detail FROM job").query(String.class).single())
        .contains("seaweedfs");
  }

  private static Map<String, Object> keyed(Map<String, Object> file, String key, String type) {
    var keyed = new java.util.HashMap<>(file);
    keyed.put("key", key);
    keyed.put("contentType", type);
    return keyed;
  }

  private com.rabbitmq.client.GetResponse awaitDelivery(com.rabbitmq.client.Channel channel)
      throws java.io.IOException {
    long end = System.nanoTime() + Duration.ofSeconds(5).toNanos();
    while (System.nanoTime() < end) {
      var delivery = channel.basicGet(REQUESTS, false);
      if (delivery != null) {
        return delivery;
      }
    }
    throw new AssertionError("no request arrived");
  }

  private void awaitEventsHandled(int number) {
    await().atMost(Duration.ofSeconds(10)).until(() -> count("inbox") == number);
  }

  private void insertOutboxRow(String type) {
    jdbc.sql("INSERT INTO outbox (message_id, job_id, type, body) VALUES (?, ?, ?, '{}')")
        .params(UUID.randomUUID(), UUID.randomUUID(), type)
        .update();
  }

  private long unsent() {
    return jdbc.sql("SELECT count(*) FROM outbox WHERE sent_at IS NULL").query(Long.class).single();
  }
}
