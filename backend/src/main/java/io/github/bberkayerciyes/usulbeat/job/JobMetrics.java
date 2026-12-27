package io.github.bberkayerciyes.usulbeat.job;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.time.Duration;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class JobMetrics {

  private static final Logger LOG = LoggerFactory.getLogger(JobMetrics.class);

  private final JobRepository jobs;
  private final Timer queueWait;
  private final Timer processing;
  private volatile Map<JobState, Long> counts = Map.of();

  JobMetrics(JobRepository jobs, MeterRegistry registry) {
    this.jobs = jobs;
    this.queueWait =
        Timer.builder("usul.job.queue.wait")
            .description("Creation to the first progress event")
            .publishPercentileHistogram()
            .register(registry);
    this.processing =
        Timer.builder("usul.job.processing")
            .description("First progress event to COMPLETED, retries included")
            .publishPercentileHistogram()
            .register(registry);
    for (JobState state : JobState.values()) {
      Gauge.builder("usul.jobs", () -> counts.getOrDefault(state, 0L))
          .tag("state", state.name())
          .register(registry);
    }
  }

  void record(Job before, Job after) {
    if (before.startedAt() == null && after.startedAt() != null) {
      queueWait.record(Duration.between(after.createdAt(), after.startedAt()));
    }
    if (after.state() == JobState.COMPLETED && after.startedAt() != null) {
      processing.record(Duration.between(after.startedAt(), after.finishedAt()));
    }
  }

  @Scheduled(fixedDelayString = "${usul.jobs.metrics-interval}")
  void refresh() {
    try {
      counts = jobs.countByState();
    } catch (DataAccessException e) {
      LOG.debug("Job counts not available: {}", e.getMessage());
    }
  }
}
