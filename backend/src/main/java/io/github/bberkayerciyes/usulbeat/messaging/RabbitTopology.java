package io.github.bberkayerciyes.usulbeat.messaging;

import java.time.Duration;
import java.util.stream.Stream;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Declarables;
import org.springframework.amqp.core.DirectExchange;
import org.springframework.amqp.core.FanoutExchange;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Every exchange, queue and binding. Declared again on each new connection. See docs/adr/0008. */
@Configuration(proxyBeanMethods = false)
class RabbitTopology {

  static final String EXCHANGE = "usul.messages";
  static final String DEAD_LETTER_EXCHANGE = "usul.dead-letters";
  static final String WORKER_REQUESTS = "usul.worker.requests";
  static final String BACKEND_EVENTS = "usul.backend.events";
  static final String DEAD_LETTERS = "usul.dead-letters";

  private static final int EVENT_ATTEMPTS = 10;
  private static final int NO_LIMIT = -1;

  @Bean
  Declarables topology(MessagingProperties properties) {
    var exchange = new DirectExchange(EXCHANGE);
    var deadLetterExchange = new FanoutExchange(DEAD_LETTER_EXCHANGE);

    // "failed" delays a crash and a basic.reject, but not a message that a worker returns with
    // basic.nack because it shuts down.
    Queue requests =
        withDeadLetters(
            retrying(WORKER_REQUESTS, "failed", properties.retryMin(), properties.retryMax())
                .deliveryLimit(properties.maxAttempts() - 1));
    // "all" also delays basic.nack, which the listeners use while the database is down.
    Queue events =
        withDeadLetters(
            retrying(BACKEND_EVENTS, "all", Duration.ofSeconds(1), Duration.ofSeconds(30))
                .deliveryLimit(EVENT_ATTEMPTS - 1));
    Queue deadLetters =
        retrying(DEAD_LETTERS, "all", Duration.ofSeconds(1), Duration.ofSeconds(1))
            .deliveryLimit(NO_LIMIT)
            .build();

    var bindingsOfEarlierRequests =
        MessageTypes.REQUESTS_BEFORE.stream()
            .map(type -> BindingBuilder.bind(requests).to(exchange).with(type));

    return new Declarables(
        Stream.concat(
                Stream.of(
                    exchange,
                    deadLetterExchange,
                    requests,
                    events,
                    deadLetters,
                    BindingBuilder.bind(requests).to(exchange).with(MessageTypes.REQUESTED),
                    BindingBuilder.bind(requests).to(exchange).with(MessageTypes.RENDER_REQUESTED),
                    BindingBuilder.bind(events).to(exchange).with(MessageTypes.PROGRESSED),
                    BindingBuilder.bind(events).to(exchange).with(MessageTypes.COMPLETED),
                    BindingBuilder.bind(events).to(exchange).with(MessageTypes.FAILED),
                    BindingBuilder.bind(deadLetters).to(deadLetterExchange)),
                bindingsOfEarlierRequests)
            .toList());
  }

  private static QueueBuilder retrying(String name, String type, Duration min, Duration max) {
    return QueueBuilder.durable(name)
        .quorum()
        .withArgument("x-delayed-retry-type", type)
        .withArgument("x-delayed-retry-min", min.toMillis())
        .withArgument("x-delayed-retry-max", max.toMillis());
  }

  private static Queue withDeadLetters(QueueBuilder queue) {
    return queue
        .deadLetterExchange(DEAD_LETTER_EXCHANGE)
        .withArgument("x-dead-letter-strategy", "at-least-once")
        // Required by at-least-once. The queues have no length limit, so nothing is rejected.
        .overflow(QueueBuilder.Overflow.rejectPublish)
        .build();
  }
}
