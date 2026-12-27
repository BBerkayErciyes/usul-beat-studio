package io.github.bberkayerciyes.usulbeat.job;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.Locale;
import java.util.UUID;
import org.springframework.core.convert.converter.Converter;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

enum ArtifactType {
  @JsonProperty("midi")
  MIDI("mid", "audio/midi"),
  @JsonProperty("wav")
  WAV("wav", "audio/wav"),
  @JsonProperty("metadata")
  METADATA("json", "application/json");

  private final String extension;
  private final MediaType contentType;

  ArtifactType(String extension, String contentType) {
    this.extension = extension;
    this.contentType = MediaType.parseMediaType(contentType);
  }

  MediaType contentType() {
    return contentType;
  }

  String path() {
    return name().toLowerCase(Locale.ROOT);
  }

  String url(UUID jobId) {
    return JobController.PATH + "/" + jobId + "/artifacts/" + path();
  }

  /** Follows from the job id only, so a repeated job writes the same object. */
  String key(UUID jobId) {
    return "jobs/" + jobId + "/beat." + extension;
  }

  /** The name that the worker's command line gives the same beat. */
  String fileName(Job job) {
    JobParameters parameters = job.parameters();
    // The seed names a generated beat, but many edits can start from it.
    String edit = job.parentId() == null ? "" : "-edit-" + job.id().toString().substring(0, 8);
    return "%s-%d-%s-seed%d%s.%s"
        .formatted(
            parameters.usulId(),
            parameters.tempo().bpm(),
            parameters.tempo().unit().label(),
            job.seed(),
            edit,
            extension);
  }

  /** Reads the type from a URL. Any other text is a bad request. */
  @Component
  static class FromPath implements Converter<String, ArtifactType> {

    @Override
    public ArtifactType convert(String text) {
      for (ArtifactType type : values()) {
        if (type.path().equals(text)) {
          return type;
        }
      }
      throw new IllegalArgumentException("unknown artifact type");
    }
  }
}
