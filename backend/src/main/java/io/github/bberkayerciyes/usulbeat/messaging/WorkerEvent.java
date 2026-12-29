package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * What the messaging module learned about a job. Published as an application event inside the
 * transaction that stores the inbox row, so both are saved or none.
 */
public sealed interface WorkerEvent {

  UUID jobId();

  record Progressed(UUID jobId, String state, int attempt) implements WorkerEvent {}

  /** The loop of a song can be heard. The song is still being rendered. */
  record Previewed(UUID jobId, int bpm, String key, StoredFile loop) implements WorkerEvent {}

  /** The tempo and key that were used. The loop is null if the job was a loop. */
  record Completed(
      UUID jobId, int bpm, String key, StoredFile midi, StoredFile wav, @Nullable StoredFile loop)
      implements WorkerEvent {}

  /** No file: the stems could not be made. */
  record StemsFinished(UUID jobId, @Nullable StoredFile stems) implements WorkerEvent {}

  record Failed(UUID jobId, String code, String detail) implements WorkerEvent {}

  /** The request ended in the dead letter queue. No worker will report a result. */
  record DeadLettered(UUID jobId, String reason) implements WorkerEvent {

    /** The broker's reason for a message that was returned too often. */
    public static final String DELIVERY_LIMIT = "delivery_limit";
  }

  record StoredFile(long size, String sha256) {}
}
