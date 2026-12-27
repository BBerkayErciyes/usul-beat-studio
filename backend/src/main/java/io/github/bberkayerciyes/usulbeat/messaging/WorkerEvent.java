package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.UUID;

/**
 * What the messaging module learned about a job. Published as an application event inside the
 * transaction that stores the inbox row, so both are saved or none.
 */
public sealed interface WorkerEvent {

  UUID jobId();

  record Progressed(UUID jobId, String state, int attempt) implements WorkerEvent {}

  record Completed(UUID jobId, StoredFile midi, StoredFile wav) implements WorkerEvent {}

  record Failed(UUID jobId, String code, String detail) implements WorkerEvent {}

  /** The request ended in the dead letter queue. No worker will report a result. */
  record DeadLettered(UUID jobId, String reason) implements WorkerEvent {

    /** The broker's reason for a message that was returned too often. */
    public static final String DELIVERY_LIMIT = "delivery_limit";
  }

  record StoredFile(long size, String sha256) {}
}
