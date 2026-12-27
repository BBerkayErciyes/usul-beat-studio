package io.github.bberkayerciyes.usulbeat.messaging;

import io.micrometer.core.instrument.MeterRegistry;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Sends outbox rows and marks them as sent after the broker's confirm. The rows stay locked in the
 * meantime and other instances skip them. If this instance stops in between, the row is sent again.
 */
@Component
class OutboxPublisher {

  private static final Logger LOG = LoggerFactory.getLogger(OutboxPublisher.class);
  private static final int BATCH = 50;

  private final JdbcClient jdbc;
  private final RabbitTemplate rabbit;
  private final TransactionTemplate transaction;
  private final MessagingProperties properties;
  private final AtomicLong backlog = new AtomicLong();
  private volatile Instant pausedUntil = Instant.MIN;

  OutboxPublisher(
      JdbcClient jdbc,
      RabbitTemplate rabbit,
      TransactionTemplate transaction,
      MessagingProperties properties,
      MeterRegistry metrics) {
    this.jdbc = jdbc;
    this.rabbit = rabbit;
    this.transaction = transaction;
    this.properties = properties;
    metrics.gauge("usul.outbox.backlog", backlog);
  }

  private record Row(long id, UUID messageId, UUID jobId, String type, String body) {}

  private record Batch(int found, int sent) {}

  @Scheduled(fixedDelayString = "${usul.messaging.outbox-interval}")
  void publishPending() {
    if (Instant.now().isBefore(pausedUntil)) {
      return;
    }
    try {
      Batch batch;
      do {
        batch = transaction.execute(status -> publishBatch());
      } while (batch.found() == BATCH && batch.sent() == BATCH);
      if (batch.sent() < batch.found()) {
        pause(
            "%d of %d messages not confirmed"
                .formatted(batch.found() - batch.sent(), batch.found()));
      }
      backlog.set(
          jdbc.sql("SELECT count(*) FROM outbox WHERE sent_at IS NULL").query(Long.class).single());
    } catch (DataAccessException | TransactionException e) {
      pause("database not available: " + e.getMessage());
    }
  }

  private void pause(String reason) {
    LOG.warn("Outbox pauses for {} ms: {}", properties.outboxPause().toMillis(), reason);
    pausedUntil = Instant.now().plus(properties.outboxPause());
  }

  private Batch publishBatch() {
    List<Row> rows =
        jdbc.sql(
                """
                SELECT id, message_id, job_id, type, body FROM outbox
                WHERE sent_at IS NULL ORDER BY id LIMIT ? FOR UPDATE SKIP LOCKED
                """)
            .param(BATCH)
            .query(Row.class)
            .list();
    Map<Row, CorrelationData> waiting = new LinkedHashMap<>();
    for (Row row : rows) {
      var correlation = new CorrelationData(row.messageId().toString());
      try {
        rabbit.send(RabbitTopology.EXCHANGE, row.type(), message(row), correlation);
        waiting.put(row, correlation);
      } catch (AmqpException e) {
        LOG.warn("Cannot publish: {}", e.getMessage());
        break;
      }
    }

    List<Long> confirmed = new ArrayList<>();
    long deadline = System.nanoTime() + properties.confirmTimeout().toNanos();
    waiting.forEach((row, correlation) -> {
      if (isConfirmed(row, correlation, deadline - System.nanoTime())) {
        confirmed.add(row.id());
      }
    });
    for (long id : confirmed) {
      jdbc.sql("UPDATE outbox SET sent_at = now() WHERE id = ?").param(id).update();
    }
    return new Batch(rows.size(), confirmed.size());
  }

  private static boolean isConfirmed(Row row, CorrelationData correlation, long nanos) {
    try {
      var confirm = correlation.getFuture().get(Math.max(0, nanos), TimeUnit.NANOSECONDS);
      if (correlation.getReturned() != null) {
        LOG.warn("No queue for message {} of job {}", row.messageId(), row.jobId());
        return false;
      }
      return confirm.ack();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return false;
    } catch (ExecutionException | TimeoutException e) {
      return false;
    }
  }

  private static Message message(Row row) {
    return MessageBuilder.withBody(row.body().getBytes(StandardCharsets.UTF_8))
        .setContentType(MessageProperties.CONTENT_TYPE_JSON)
        .setDeliveryMode(MessageDeliveryMode.PERSISTENT)
        .setMessageId(row.messageId().toString())
        .setCorrelationId(row.jobId().toString())
        .setType(row.type())
        .build();
  }

  @Scheduled(fixedDelayString = "PT1H")
  void deleteOldRows() {
    jdbc.sql("DELETE FROM outbox WHERE sent_at < now() - interval '7 days'").update();
    jdbc.sql("DELETE FROM inbox WHERE received_at < now() - interval '30 days'").update();
  }
}
