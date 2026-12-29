package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent.StoredFile;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One row of the job table. Fields that do not apply are null. Either {@code song} or {@code usul}
 * is set. The tempo and key of a song are what was asked for until it is completed, then what was
 * used.
 */
record Job(
    UUID id,
    JobState state,
    int attempt,
    long version,
    @Nullable SongSettings song,
    @Nullable UsulBeat usul,
    long seed,
    String modelVersion,
    Instant createdAt,
    Instant updatedAt,
    @Nullable Instant startedAt,
    @Nullable Instant finishedAt,
    @Nullable String errorCode,
    @Nullable String errorDetail,
    @Nullable Files files) {

  /** Null for a file that the job does not have. */
  record Files(
      StoredFile midi, StoredFile wav, @Nullable StoredFile loop, @Nullable StoredFile stems) {}

  static Job queued(UUID id, SongSettings song, long seed, String modelVersion, Instant now) {
    return new Job(
        id,
        JobState.QUEUED,
        0,
        1,
        song,
        null,
        seed,
        modelVersion,
        now,
        now,
        null,
        null,
        null,
        null,
        null);
  }

  Job progressedTo(JobState next, int newAttempt, Instant now) {
    return with(
        next, newAttempt, song, now, startedAt == null ? now : startedAt, null, null, null, null);
  }

  Job completedWith(int bpm, String key, Files newFiles, Instant now) {
    SongSettings used = new SongSettings(song.styleId(), bpm, key, song.length());
    return with(JobState.COMPLETED, attempt, used, now, startedAt, now, null, null, newFiles);
  }

  Job failedWith(String code, String detail, Instant now) {
    return with(JobState.FAILED, attempt, song, now, startedAt, now, code, detail, null);
  }

  private Job with(
      JobState next,
      int newAttempt,
      SongSettings newSong,
      Instant now,
      Instant started,
      Instant finished,
      String code,
      String detail,
      Files newFiles) {
    return new Job(
        id,
        next,
        newAttempt,
        version + 1,
        newSong,
        usul,
        seed,
        modelVersion,
        createdAt,
        now,
        started,
        finished,
        code,
        detail,
        newFiles);
  }
}
