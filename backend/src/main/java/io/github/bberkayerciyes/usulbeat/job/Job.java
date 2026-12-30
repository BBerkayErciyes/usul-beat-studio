package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent.StoredFile;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One row of the job table. Fields that do not apply are null. Either {@code song} or {@code usul}
 * is set. The tempo and key of a song are what was asked for until it is completed, then what was
 * used. An edited song has a parent: the song that was opened.
 */
record Job(
    UUID id,
    @Nullable UUID parentId,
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
    @Nullable Files files,
    FilesState filesState,
    @Nullable StemsState stemsState) {

  /**
   * Null for a file that the job does not have. While a song is rendered, only the loop is there.
   */
  record Files(
      @Nullable StoredFile midi,
      @Nullable StoredFile wav,
      @Nullable StoredFile loop,
      @Nullable StoredFile stems) {}

  static Job queued(
      UUID id,
      @Nullable UUID parentId,
      SongSettings song,
      long seed,
      String modelVersion,
      Instant now) {
    return new Job(
        id,
        parentId,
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
        null,
        FilesState.TEMPORARY,
        null);
  }

  Job progressedTo(JobState next, int newAttempt, Instant now) {
    Instant started = startedAt == null ? now : startedAt;
    return with(next, newAttempt, song, now, started, null, null, null, files, null);
  }

  /** The state stays: only the loop can be heard now. */
  Job previewedWith(int bpm, String key, StoredFile loop, Instant now) {
    Files preview = new Files(null, null, loop, null);
    return with(
        state, attempt, song.with(bpm, key), now, startedAt, null, null, null, preview, null);
  }

  Job completedWith(int bpm, String key, Files newFiles, Instant now) {
    return with(
        JobState.COMPLETED,
        attempt,
        song.with(bpm, key),
        now,
        startedAt,
        now,
        null,
        null,
        newFiles,
        newFiles.stems() == null ? null : StemsState.READY);
  }

  Job failedWith(String code, String detail, Instant now) {
    return with(JobState.FAILED, attempt, song, now, startedAt, now, code, detail, null, null);
  }

  /** A completed job stays completed, whatever happens to its stems. */
  Job withStems(StemsState next, @Nullable StoredFile stems, Instant now) {
    Files all = new Files(files.midi(), files.wav(), files.loop(), stems);
    return with(state, attempt, song, now, startedAt, finishedAt, null, null, all, next);
  }

  boolean isEdited() {
    return parentId != null;
  }

  boolean hasFiles() {
    return state == JobState.COMPLETED && filesState.available();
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
      Files newFiles,
      StemsState newStems) {
    return new Job(
        id,
        parentId,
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
        newFiles,
        filesState,
        newStems);
  }
}
