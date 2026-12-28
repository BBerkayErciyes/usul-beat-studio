package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.LearnedDrums;
import io.github.bberkayerciyes.usulbeat.catalog.Sound;
import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent.StoredFile;
import java.time.Instant;
import java.util.UUID;

/** One row of the job table. Fields that do not apply are null. */
record Job(
    UUID id,
    JobState state,
    int attempt,
    long version,
    JobParameters parameters,
    Sound sound,
    LearnedDrums drums,
    long seed,
    String modelVersion,
    UUID parentId,
    Instant createdAt,
    Instant updatedAt,
    Instant startedAt,
    Instant finishedAt,
    String errorCode,
    String errorDetail,
    StoredFile midi,
    StoredFile wav) {

  static Job queued(
      UUID id,
      JobParameters parameters,
      Sound sound,
      LearnedDrums drums,
      long seed,
      String modelVersion,
      UUID parentId,
      Instant now) {
    return new Job(
        id,
        JobState.QUEUED,
        0,
        1,
        parameters,
        sound,
        drums,
        seed,
        modelVersion,
        parentId,
        now,
        now,
        null,
        null,
        null,
        null,
        null,
        null);
  }

  Job progressedTo(JobState next, int newAttempt, Instant now) {
    return new Job(
        id,
        next,
        newAttempt,
        version + 1,
        parameters,
        sound,
        drums,
        seed,
        modelVersion,
        parentId,
        createdAt,
        now,
        startedAt == null ? now : startedAt,
        null,
        null,
        null,
        null,
        null);
  }

  Job completedWith(StoredFile newMidi, StoredFile newWav, Instant now) {
    return new Job(
        id,
        JobState.COMPLETED,
        attempt,
        version + 1,
        parameters,
        sound,
        drums,
        seed,
        modelVersion,
        parentId,
        createdAt,
        now,
        startedAt,
        now,
        null,
        null,
        newMidi,
        newWav);
  }

  Job failedWith(String code, String detail, Instant now) {
    return new Job(
        id,
        JobState.FAILED,
        attempt,
        version + 1,
        parameters,
        sound,
        drums,
        seed,
        modelVersion,
        parentId,
        createdAt,
        now,
        startedAt,
        now,
        code,
        detail,
        null,
        null);
  }
}
