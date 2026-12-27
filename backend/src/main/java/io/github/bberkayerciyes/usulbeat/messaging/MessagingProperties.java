package io.github.bberkayerciyes.usulbeat.messaging;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("usul.messaging")
record MessagingProperties(
    int maxAttempts,
    Duration retryMin,
    Duration retryMax,
    Duration outboxInterval,
    Duration outboxPause,
    Duration confirmTimeout) {}
