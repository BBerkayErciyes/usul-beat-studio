package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.Tempo;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** The job as the API and the event stream show it. */
record JobView(
    UUID id,
    JobState state,
    int attempt,
    long version,
    String usulId,
    @Schema(description = "False: no musician has checked the pattern of this usul yet.")
        boolean verifiedByMusician,
    Tempo tempo,
    int bars,
    double density,
    double variation,
    double groove,
    long seed,
    String modelVersion,
    @Schema(description = "Id of the kit. Older beats can have one that is no longer offered.")
        String kit,
    @Schema(description = "Mix of the darbuka with trap drums. Missing if the beat has none.")
        @Nullable String mixPreset,
    @Schema(description = "Where the drum kit comes from. Missing for a rhythm without one.")
        @Nullable DrumsView drums,
    @Schema(description = "The beat that was edited. Missing for a generated beat.")
        @Nullable UUID parentId,
    @Schema(description = "False: another model version made it, so an edit would sound different.")
        boolean editable,
    Instant createdAt,
    Instant updatedAt,
    @Nullable Instant finishedAt,
    @Nullable ErrorView error,
    List<ArtifactView> artifacts) {

  /** Style and model exist for learned drums only. */
  record DrumsView(DrumSource source, @Nullable String style, @Nullable String model) {}

  record ErrorView(String code, String message) {}

  record ArtifactView(
      String type,
      String url,
      String contentType,
      @Nullable Long sizeBytes,
      @Nullable String sha256) {}

  private static DrumsView drums(Job job, boolean hasDrumKit) {
    if (!hasDrumKit) {
      return null;
    }
    return job.drums() == null
        ? new DrumsView(DrumSource.TRAP, null, null)
        : new DrumsView(DrumSource.LEARNED, job.drums().style(), job.drums().model());
  }

  static JobView of(Job job, boolean verifiedByMusician, boolean editable, boolean hasDrumKit) {
    JobParameters parameters = job.parameters();
    return new JobView(
        job.id(),
        job.state(),
        job.attempt(),
        job.version(),
        parameters.usulId(),
        verifiedByMusician,
        parameters.tempo(),
        8,
        parameters.density(),
        parameters.variation(),
        parameters.groove(),
        job.seed(),
        job.modelVersion(),
        job.sound().kit(),
        job.sound().mixPreset(),
        drums(job, hasDrumKit),
        job.parentId(),
        editable,
        job.createdAt(),
        job.updatedAt(),
        job.finishedAt(),
        job.errorCode() == null
            ? null
            : new ErrorView(job.errorCode(), FailureCodes.text(job.errorCode())),
        job.state() == JobState.COMPLETED ? artifacts(job) : List.of());
  }

  private static List<ArtifactView> artifacts(Job job) {
    return List.of(
        view(job, ArtifactType.MIDI, job.midi().size(), job.midi().sha256()),
        view(job, ArtifactType.WAV, job.wav().size(), job.wav().sha256()),
        view(job, ArtifactType.METADATA, null, null));
  }

  private static ArtifactView view(Job job, ArtifactType type, Long size, String sha256) {
    return new ArtifactView(
        type.path(), type.url(job.id()), type.contentType().toString(), size, sha256);
  }
}
