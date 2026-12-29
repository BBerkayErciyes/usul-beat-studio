package io.github.bberkayerciyes.usulbeat.job;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.Locale;
import java.util.UUID;
import org.springframework.core.convert.converter.Converter;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

enum ArtifactType {
  @JsonProperty("midi")
  MIDI("beat.mid", "audio/midi"),
  /** The song, or the loop if the job was a loop. */
  @JsonProperty("wav")
  WAV("beat.wav", "audio/wav"),
  /** The loop next to a song. */
  @JsonProperty("loop")
  LOOP("loop.wav", "audio/wav"),
  @JsonProperty("stems")
  STEMS("stems.zip", "application/zip"),
  @JsonProperty("metadata")
  METADATA("beat.json", "application/json");

  private final String stored;
  private final MediaType contentType;

  ArtifactType(String stored, String contentType) {
    this.stored = stored;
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
    return "jobs/" + jobId + "/" + stored;
  }

  /**
   * The loop of a song can be read before the song is completed. A loop job has no second loop, and
   * a beat of the usul studio has neither loop nor stems.
   */
  boolean isOf(Job job) {
    if (job.files() == null || !job.filesState().available()) {
      return false;
    }
    return switch (this) {
      case MIDI, WAV, METADATA -> job.state() == JobState.COMPLETED;
      case LOOP -> job.files().loop() != null;
      case STEMS -> job.files().stems() != null;
    };
  }

  String fileName(Job job) {
    String extension = stored.substring(stored.lastIndexOf('.') + 1);
    String part =
        switch (this) {
          case LOOP -> "-loop";
          case STEMS -> "-stems";
          default -> "";
        };
    if (job.usul() != null) {
      return "%s-%d-%s-seed%d.%s"
          .formatted(
              job.usul().usulId(),
              job.usul().bpm(),
              job.usul().tempoUnit().toLowerCase(Locale.ROOT),
              job.seed(),
              extension);
    }
    SongSettings song = job.song();
    return "%s-%dbpm-%s-seed%d-%s%s.%s"
        .formatted(
            song.styleId(),
            song.bpm(),
            song.key().replace("#", "sharp"),
            job.seed(),
            song.length().value(),
            part,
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
