package io.github.bberkayerciyes.usulbeat.job;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/** What a listener thinks of a song, and everything that is needed to make the song again. */
record Rating(
    UUID jobId,
    boolean liked,
    Instant ratedAt,
    String styleId,
    int bpm,
    String key,
    String length,
    long seed,
    String modelVersion,
    @Schema(description = "Only the layers that are not on auto.") Map<String, String> layers) {

  static Rating of(Job job, boolean liked, Instant now) {
    SongSettings song = job.song();
    return new Rating(
        job.id(),
        liked,
        now,
        song.styleId(),
        song.bpm(),
        song.key(),
        song.length().value(),
        job.seed(),
        job.modelVersion(),
        song.layers());
  }
}
