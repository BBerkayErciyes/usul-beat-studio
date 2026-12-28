package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.bberkayerciyes.usulbeat.catalog.Sound;
import io.github.bberkayerciyes.usulbeat.catalog.Tempo;
import io.github.bberkayerciyes.usulbeat.catalog.TempoUnit;
import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent;
import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent.StoredFile;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;

class JobTransitionsTest {

  private static final UUID ID = UUID.randomUUID();
  private static final Instant CREATED = Instant.parse("2026-01-15T10:00:00Z");
  private static final Instant NOW = CREATED.plusSeconds(10);
  private static final StoredFile FILE = new StoredFile(1, "ab");
  private static final WorkerEvent COMPLETED = new WorkerEvent.Completed(ID, FILE, FILE);
  private static final WorkerEvent FAILED = new WorkerEvent.Failed(ID, "STORAGE_FAILED", "text");

  @ParameterizedTest
  @CsvSource({
    // stored state and attempt, event state and attempt, accepted
    "QUEUED,0,GENERATING,1,true",
    "QUEUED,0,RENDERING,1,true",
    "GENERATING,1,RENDERING,1,true",
    "GENERATING,1,GENERATING,1,false",
    "RENDERING,1,GENERATING,1,false",
    "RENDERING,1,RENDERING,1,false",
    "RENDERING,1,GENERATING,2,true",
    "GENERATING,1,GENERATING,2,true",
    "GENERATING,2,RENDERING,1,false",
    "RENDERING,2,GENERATING,1,false",
    "COMPLETED,1,GENERATING,2,false",
    "FAILED,1,RENDERING,2,false"
  })
  void progressNeverGoesBack(
      JobState state, int attempt, String next, int nextAttempt, boolean accepted) {
    Job job = job(state, attempt);
    var result = JobTransitions.apply(job, new WorkerEvent.Progressed(ID, next, nextAttempt), NOW);
    assertThat(result.isPresent()).isEqualTo(accepted);
    result.ifPresent(changed -> {
      assertThat(changed.state()).isEqualTo(JobState.valueOf(next));
      assertThat(changed.attempt()).isEqualTo(nextAttempt);
      assertThat(changed.version()).isEqualTo(job.version() + 1);
    });
  }

  @ParameterizedTest
  @EnumSource(names = {"QUEUED", "GENERATING", "RENDERING"})
  void resultsAreAcceptedFromEveryOpenState(JobState state) {
    Job job = job(state, 1);
    Job completed = JobTransitions.apply(job, COMPLETED, NOW).orElseThrow();
    assertThat(completed.state()).isEqualTo(JobState.COMPLETED);
    assertThat(completed.midi()).isEqualTo(FILE);
    assertThat(completed.finishedAt()).isEqualTo(NOW);

    Job failed = JobTransitions.apply(job, FAILED, NOW).orElseThrow();
    assertThat(failed.state()).isEqualTo(JobState.FAILED);
    assertThat(failed.errorCode()).isEqualTo("STORAGE_FAILED");
    assertThat(JobTransitions.timeOut(job, NOW).orElseThrow().errorCode()).isEqualTo("TIMED_OUT");
  }

  @ParameterizedTest
  @EnumSource(names = {"COMPLETED", "FAILED"})
  void terminalStatesAreNeverLeft(JobState state) {
    Job job = job(state, 1);
    assertThat(JobTransitions.apply(job, COMPLETED, NOW)).isEmpty();
    assertThat(JobTransitions.apply(job, FAILED, NOW)).isEmpty();
    assertThat(JobTransitions.apply(job, new WorkerEvent.DeadLettered(ID, "x"), NOW)).isEmpty();
    assertThat(JobTransitions.timeOut(job, NOW)).isEmpty();
  }

  @Test
  void deadLetterReasonBecomesACode() {
    Job job = job(JobState.RENDERING, 1);
    assertThat(
            JobTransitions.apply(job, new WorkerEvent.DeadLettered(ID, "delivery_limit"), NOW)
                .orElseThrow()
                .errorCode())
        .isEqualTo("WORKER_CRASHED");
    assertThat(
            JobTransitions.apply(job, new WorkerEvent.DeadLettered(ID, "rejected"), NOW)
                .orElseThrow()
                .errorCode())
        .isEqualTo("MESSAGE_REJECTED");
  }

  @Test
  void startTimeIsKeptWhenAnAttemptIsRepeated() {
    Job started = job(JobState.QUEUED, 0).progressedTo(JobState.GENERATING, 1, NOW);
    Job again = started.progressedTo(JobState.GENERATING, 2, NOW.plusSeconds(60));
    assertThat(again.startedAt()).isEqualTo(NOW);
  }

  private static Job job(JobState state, int attempt) {
    var parameters =
        new JobParameters("roman-9-8-2223", new Tempo(110, TempoUnit.QUARTER), 0.5, 0.4, 0.5);
    Job queued =
        Job.queued(
            ID, parameters, new Sound("darbuka-deep", null), null, 7, "rule-v1", null, CREATED);
    return switch (state) {
      case QUEUED -> queued;
      case GENERATING, RENDERING -> queued.progressedTo(state, attempt, CREATED);
      case COMPLETED ->
          queued.progressedTo(JobState.RENDERING, attempt, CREATED).completedWith(FILE, FILE, NOW);
      case FAILED ->
          queued.progressedTo(JobState.RENDERING, attempt, CREATED).failedWith("X", "x", NOW);
    };
  }
}
