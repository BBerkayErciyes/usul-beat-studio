package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent;
import java.time.Instant;
import java.util.Optional;

/**
 * The state machine. Returns the changed job, or nothing when the event is late, repeated or out of
 * order. No terminal state is ever left, and an attempt never goes back.
 */
final class JobTransitions {

  private JobTransitions() {}

  static Optional<Job> apply(Job job, WorkerEvent event, Instant now) {
    if (job.state().isTerminal()) {
      return stems(job, event, now);
    }
    return switch (event) {
      case WorkerEvent.Previewed preview ->
          job.files() == null
              ? Optional.of(job.previewedWith(preview.bpm(), preview.key(), preview.loop(), now))
              : Optional.empty();
      case WorkerEvent.StemsFinished ignored -> Optional.empty();
      case WorkerEvent.Progressed progressed -> progress(job, progressed, now);
      // A progress event can be lost or late, so a result is accepted from every open state.
      case WorkerEvent.Completed completed ->
          Optional.of(job.completedWith(completed.bpm(), completed.key(), files(completed), now));
      case WorkerEvent.Failed failed ->
          Optional.of(job.failedWith(failed.code(), failed.detail(), now));
      case WorkerEvent.DeadLettered dead ->
          Optional.of(job.failedWith(FailureCodes.ofDeadLetter(dead.reason()), "dead letter", now));
    };
  }

  /** The only thing that still changes after the end. */
  private static Optional<Job> stems(Job job, WorkerEvent event, Instant now) {
    if (job.stemsState() != StemsState.MAKING) {
      return Optional.empty();
    }
    return switch (event) {
      case WorkerEvent.StemsFinished(var id, var file) ->
          Optional.of(
              job.withStems(file == null ? StemsState.FAILED : StemsState.READY, file, now));
      case WorkerEvent.DeadLettered dead ->
          Optional.of(job.withStems(StemsState.FAILED, null, now));
      default -> Optional.empty();
    };
  }

  private static Job.Files files(WorkerEvent.Completed event) {
    return new Job.Files(event.midi(), event.wav(), event.loop(), null);
  }

  static Optional<Job> timeOut(Job job, Instant now) {
    if (job.stemsState() == StemsState.MAKING) {
      return Optional.of(job.withStems(StemsState.FAILED, null, now));
    }
    return job.state().isTerminal()
        ? Optional.empty()
        : Optional.of(
            job.failedWith(FailureCodes.TIMED_OUT, "no progress in state " + job.state(), now));
  }

  private static Optional<Job> progress(Job job, WorkerEvent.Progressed event, Instant now) {
    JobState next = JobState.valueOf(event.state());
    boolean isLater =
        event.attempt() > job.attempt()
            || (event.attempt() == job.attempt() && next.compareTo(job.state()) > 0);
    return isLater ? Optional.of(job.progressedTo(next, event.attempt(), now)) : Optional.empty();
  }
}
