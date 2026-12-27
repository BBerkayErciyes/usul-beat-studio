package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent;
import java.util.Map;

/** Reason codes of a failed job, and what the client is told. Worker codes come from contracts/. */
final class FailureCodes {

  static final String WORKER_CRASHED = "WORKER_CRASHED";
  static final String MESSAGE_REJECTED = "MESSAGE_REJECTED";
  static final String TIMED_OUT = "TIMED_OUT";

  private static final Map<String, String> TEXTS =
      Map.of(
          "INVALID_REQUEST",
          "The worker did not accept the parameters.",
          "UNKNOWN_USUL",
          "The worker does not know this usul.",
          "GENERATION_FAILED",
          "The beat could not be generated.",
          "RENDERING_FAILED",
          "The beat could not be rendered.",
          "STORAGE_FAILED",
          "The files could not be stored. Try again later.",
          WORKER_CRASHED,
          "The worker stopped several times while it processed this job.",
          MESSAGE_REJECTED,
          "The worker could not read the request.",
          TIMED_OUT,
          "The job took too long. Try again later.");

  private FailureCodes() {}

  static String ofDeadLetter(String reason) {
    return reason.equals(WorkerEvent.DeadLettered.DELIVERY_LIMIT)
        ? WORKER_CRASHED
        : MESSAGE_REJECTED;
  }

  static String text(String code) {
    return TEXTS.getOrDefault(code, "An internal error stopped the job.");
  }
}
