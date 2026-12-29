package io.github.bberkayerciyes.usulbeat.job;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("usul.jobs")
record JobProperties(
    String modelVersion,
    int maxActive,
    Duration queuedTimeout,
    Duration runningTimeout,
    Duration watchdogInterval,
    Duration cleanupInterval,
    Duration metricsInterval,
    Duration streamHeartbeat,
    Duration streamMaxAge) {}
