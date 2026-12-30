package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent.StoredFile;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** The job as the API and the event stream show it. */
record JobView(
    UUID id,
    @Schema(description = "The song that was opened, if this one was edited.")
        @Nullable UUID parentId,
    JobState state,
    int attempt,
    long version,
    @Schema(description = "Missing for a beat of the earlier usul studio.")
        @Nullable String styleId,
    @Schema(description = "Set only for a beat of the earlier usul studio.")
        @Nullable String usulId,
    @Schema(description = "Missing until the song is completed, unless it was chosen.")
        @Nullable Integer bpm,
    @Schema(description = "Tonic. Missing until the song is completed, unless it was chosen.")
        @Nullable String key,
    @Schema(description = "Missing for a beat of the earlier usul studio.")
        @Nullable SongLength length,
    @Schema(description = "Only the layers that are not on auto.") Map<String, String> layers,
    long seed,
    String modelVersion,
    Instant createdAt,
    Instant updatedAt,
    @Nullable Instant finishedAt,
    @Nullable ErrorView error,
    @Schema(description = "Missing until somebody asks for the stems.") @Nullable StemsState stems,
    @Schema(description = "The song was not saved, and another one was made. It can be made again.")
        boolean filesDeleted,
    List<ArtifactView> artifacts) {

  record ErrorView(String code, String message) {}

  record ArtifactView(
      ArtifactType type,
      String url,
      String contentType,
      @Nullable Long sizeBytes,
      @Nullable String sha256) {}

  static JobView of(Job job) {
    SongSettings song = job.song();
    return new JobView(
        job.id(),
        job.song() == null ? null : job.parentId(),
        job.state(),
        job.attempt(),
        job.version(),
        song == null ? null : song.styleId(),
        song == null ? job.usul().usulId() : null,
        song == null ? Integer.valueOf(job.usul().bpm()) : song.bpm(),
        song == null ? null : song.key(),
        song == null ? null : song.length(),
        song == null ? Map.of() : song.layers(),
        job.seed(),
        job.modelVersion(),
        job.createdAt(),
        job.updatedAt(),
        job.finishedAt(),
        job.errorCode() == null
            ? null
            : new ErrorView(job.errorCode(), FailureCodes.text(job.errorCode())),
        job.stemsState(),
        !job.filesState().available(),
        artifacts(job));
  }

  private static List<ArtifactView> artifacts(Job job) {
    return Arrays.stream(ArtifactType.values())
        .filter(type -> type.isOf(job))
        .map(type -> view(job, type))
        .toList();
  }

  private static ArtifactView view(Job job, ArtifactType type) {
    StoredFile file =
        switch (type) {
          case MIDI -> job.files().midi();
          case WAV -> job.files().wav();
          case LOOP -> job.files().loop();
          case STEMS -> job.files().stems();
          case METADATA -> null;
        };
    return new ArtifactView(
        type,
        type.url(job.id()),
        type.contentType().toString(),
        file == null ? null : file.size(),
        file == null ? null : file.sha256());
  }
}
