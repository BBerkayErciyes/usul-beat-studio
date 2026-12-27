package io.github.bberkayerciyes.usulbeat.messaging;

import com.rabbitmq.client.Channel;
import java.io.IOException;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/** Stores every dead letter. If it was a request, the job can no longer finish and is failed. */
@Component
class DeadLetterListener {

  private static final Logger LOG = LoggerFactory.getLogger(DeadLetterListener.class);

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final TransactionTemplate transaction;
  private final ApplicationEventPublisher events;

  DeadLetterListener(
      JdbcClient jdbc,
      JsonMapper json,
      TransactionTemplate transaction,
      ApplicationEventPublisher events) {
    this.jdbc = jdbc;
    this.json = json;
    this.transaction = transaction;
    this.events = events;
  }

  @RabbitListener(queues = RabbitTopology.DEAD_LETTERS, concurrency = "1", ackMode = "MANUAL")
  void onMessage(Message message, Channel channel) throws IOException {
    MessageProperties properties = message.getMessageProperties();
    String queue = Objects.toString(properties.getHeader("x-first-death-queue"), "unknown");
    String reason = Objects.toString(properties.getHeader("x-first-death-reason"), "unknown");
    UUID jobId = jobId(message);

    try (var ignored = MDC.putCloseable("jobId", Objects.toString(jobId, "-"))) {
      LOG.error("Dead letter from {}, reason {}", queue, reason);
      transaction.executeWithoutResult(status -> {
        jdbc.sql("INSERT INTO dead_letter (queue, reason, job_id, body) VALUES (?, ?, ?, ?)")
            .params(queue, reason, jobId, message.getBody())
            .update();
        // A lost event does not end the job: a later event or the watchdog does.
        if (jobId != null && queue.equals(RabbitTopology.WORKER_REQUESTS)) {
          events.publishEvent(new WorkerEvent.DeadLettered(jobId, reason));
        }
      });
      channel.basicAck(properties.getDeliveryTag(), false);
    } catch (RuntimeException e) {
      LOG.error("Handling a dead letter failed, trying again", e);
      channel.basicNack(properties.getDeliveryTag(), false, true);
    }
  }

  /** The message can be anything, so the job id is taken from wherever it can be read. */
  private UUID jobId(Message message) {
    UUID fromProperties = uuid(message.getMessageProperties().getCorrelationId());
    if (fromProperties != null) {
      return fromProperties;
    }
    try {
      return uuid(json.readTree(message.getBody()).path("jobId").asString(null));
    } catch (JacksonException e) {
      return null;
    }
  }

  private static UUID uuid(String text) {
    try {
      return text == null ? null : UUID.fromString(text);
    } catch (IllegalArgumentException e) {
      return null;
    }
  }
}
