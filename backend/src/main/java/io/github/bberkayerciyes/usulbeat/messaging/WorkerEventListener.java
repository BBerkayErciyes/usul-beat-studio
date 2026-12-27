package io.github.bberkayerciyes.usulbeat.messaging;

import com.rabbitmq.client.Channel;
import java.io.IOException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.RecoverableDataAccessException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Consumes worker events. Acknowledges by hand, because since RabbitMQ 4.3 it matters how a message
 * goes back: basic.reject counts towards the delivery limit, basic.nack does not.
 */
@Component
class WorkerEventListener {

  private static final Logger LOG = LoggerFactory.getLogger(WorkerEventListener.class);

  private final WorkerEventReader reader;
  private final JdbcClient jdbc;
  private final TransactionTemplate transaction;
  private final ApplicationEventPublisher events;

  WorkerEventListener(
      WorkerEventReader reader,
      JdbcClient jdbc,
      TransactionTemplate transaction,
      ApplicationEventPublisher events) {
    this.reader = reader;
    this.jdbc = jdbc;
    this.transaction = transaction;
    this.events = events;
  }

  /** One consumer, so the events of a job stay in order. */
  @RabbitListener(queues = RabbitTopology.BACKEND_EVENTS, concurrency = "1", ackMode = "MANUAL")
  void onMessage(Message message, Channel channel) throws IOException {
    long tag = message.getMessageProperties().getDeliveryTag();
    WorkerEventReader.Received received;
    try {
      received = reader.read(message.getBody());
    } catch (InvalidMessageException e) {
      LOG.error("Worker event goes to the dead letter queue: {}", e.getMessage());
      channel.basicReject(tag, false);
      return;
    }

    try (var ignored = MDC.putCloseable("jobId", received.event().jobId().toString())) {
      handle(received);
      channel.basicAck(tag, false);
    } catch (RuntimeException e) {
      if (isDatabaseDown(e)) {
        LOG.warn("Database not available, {} waits in the queue", received.type());
        channel.basicNack(tag, false, true);
      } else {
        LOG.error("Handling {} failed", received.type(), e);
        channel.basicReject(tag, true);
      }
    }
  }

  private void handle(WorkerEventReader.Received received) {
    transaction.executeWithoutResult(status -> {
      int added =
          jdbc.sql("INSERT INTO inbox (message_id, type) VALUES (?, ?) ON CONFLICT DO NOTHING")
              .params(received.messageId(), received.type())
              .update();
      if (added == 1) {
        events.publishEvent(received.event());
      } else {
        LOG.info("Duplicate {} ignored", received.type());
      }
    });
  }

  static boolean isDatabaseDown(RuntimeException e) {
    return e instanceof DataAccessResourceFailureException
        || e instanceof TransientDataAccessException
        || e instanceof RecoverableDataAccessException
        || e instanceof TransactionException;
  }
}
