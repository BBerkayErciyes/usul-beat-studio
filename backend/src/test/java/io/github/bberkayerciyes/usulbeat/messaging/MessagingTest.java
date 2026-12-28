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

class MessagingTest extends BackendTest {

  @Autowired private OutboxPublisher publisher;
  @Autowired private TransactionTemplate transaction;
  @Autowired private ApplicationContext context;

  @Test
  void requestFitsTheContractAndCarriesTheTempoInQuarterNotes() throws Exception {
    UUID id =
        createJob(
            """
            {"usulId": "roman-9-8-2223", "tempo": {"bpm": 221, "unit": "eighth"},
             "density": 0.7, "variation": 0.1, "groove": 1, "seed": 4294967295}
            """);
    Message message = receiveRequest();
    String body = new String(message.getBody(), java.nio.charset.StandardCharsets.UTF_8);
    String schema =
        Files.readString(Path.of("../contracts/schemas/beat.job.requested.v3.schema.json"));
    assertThat(
            SchemaRegistry.withDialect(Dialects.getDraft202012())
                .getSchema(schema, InputFormat.JSON)
                .validate(body, InputFormat.JSON))
        .isEmpty();

    var payload = json.readTree(body).get("payload");
    assertThat(payload.get("bpm").asDouble()).isEqualTo(110.5);
    assertThat(payload.get("bars").asInt()).isEqualTo(8);
    assertThat(payload.get("density").asDouble()).isEqualTo(0.7);
    assertThat(payload.get("seed").asLong()).isEqualTo(4294967295L);
    assertThat(message.getMessageProperties().getCorrelationId()).isEqualTo(id.toString());
    assertThat(message.getMessageProperties().getMessageId())
        .isEqualTo(json.readTree(body).get("messageId").asString());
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
      insertOutboxRow("beat.job.requested.v3");
      CompletableFuture.runAsync(publisher::publishPending).orTimeout(3, TimeUnit.SECONDS).join();
      assertThat(unsent()).isEqualTo(1);
    });
    await().until(() -> unsent() == 0);
  }

  /** Two publishers at the same time must send every row exactly once. */
  @Test
  void parallelPublishersDoNotSendTwice() {
    for (int i = 0; i < 40; i++) {
      insertOutboxRow("beat.job.requested.v3");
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
    send(
        "beat.job.completed.v1",
        UUID.randomUUID(),
        id,
        Map.of(
            "seed",
            7,
            "modelVersion",
            "rule-v1",
            "artifacts",
            Map.of(
                "midi",
                    Map.of(
                        "key",
                        "jobs/" + foreign + "/beat.mid",
                        "contentType",
                        "audio/midi",
                        "sizeBytes",
                        1,
                        "sha256",
                        SHA),
                "wav",
                    Map.of(
                        "key",
                        "jobs/" + foreign + "/beat.wav",
                        "contentType",
                        "audio/wav",
                        "sizeBytes",
                        1,
                        "sha256",
                        SHA))));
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
