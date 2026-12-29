package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Applies worker events and timeouts to the stored jobs. */
@Component
class JobEvents {

  private static final Logger LOG = LoggerFactory.getLogger(JobEvents.class);

  private final JobRepository jobs;
  private final JobProperties properties;
  private final JobMetrics metrics;
  private final ApplicationEventPublisher events;

  JobEvents(
      JobRepository jobs,
      JobProperties properties,
      JobMetrics metrics,
      ApplicationEventPublisher events) {
    this.jobs = jobs;
    this.properties = properties;
    this.metrics = metrics;
    this.events = events;
  }

  /** Runs in the transaction of the inbox row. */
  @EventListener
  @Transactional(propagation = Propagation.MANDATORY)
  public void on(WorkerEvent event) {
    Job job = jobs.findAndLock(event.jobId()).orElse(null);
    if (job == null) {
      LOG.warn("Event for an unknown job: {}", event);
      return;
    }
    JobTransitions.apply(job, event, now())
        .ifPresentOrElse(
            changed -> save(job, changed),
            () ->
                LOG.info("Ignored in state {}, attempt {}: {}", job.state(), job.attempt(), event));
  }

  @Scheduled(fixedDelayString = "${usul.jobs.watchdog-interval}")
  @Transactional
  public void failStuckJobs() {
    Instant now = now();
    var stuck =
        jobs.findStuckAndLock(
            now.minus(properties.queuedTimeout()), now.minus(properties.runningTimeout()));
    for (Job job : stuck) {
      try (var ignored = MDC.putCloseable("jobId", job.id().toString())) {
        JobTransitions.timeOut(job, now).ifPresent(changed -> save(job, changed));
      }
    }
  }

  private void save(Job before, Job after) {
    jobs.update(after);
    metrics.record(before, after);
    if (after.state() == JobState.FAILED) {
      LOG.warn("{} -> FAILED: {}, {}", before.state(), after.errorCode(), after.errorDetail());
    } else {
      LOG.info("{} -> {}, attempt {}", before.state(), after.state(), after.attempt());
    }
    if (before.state() != JobState.COMPLETED && after.state() == JobState.COMPLETED) {
      // Not when the song was requested: until now the one before could still be heard and saved.
      jobs.expireFilesBefore(after);
    }
    if (after.stemsState() == StemsState.READY && !after.filesState().available()) {
      jobs.expireFiles(after.id());
    }
    events.publishEvent(new JobChanged(after));
  }

  private static Instant now() {
    return Instant.now().truncatedTo(ChronoUnit.MICROS);
  }
}
