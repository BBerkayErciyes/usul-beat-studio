package io.github.bberkayerciyes.usulbeat.job;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "ratings")
class RatingController {

  private static final String OF_A_SONG = JobController.PATH + "/{id}/rating";
  private static final String ALL = "/api/v1/ratings";

  private final JobService jobs;
  private final RatingRepository ratings;

  RatingController(JobService jobs, RatingRepository ratings) {
    this.jobs = jobs;
    this.ratings = ratings;
  }

  record RatingRequest(@NotNull Boolean liked) {}

  record RatingExport(int formatVersion, Instant exportedAt, List<Rating> ratings) {}

  @PutMapping(OF_A_SONG)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  @Operation(
      summary = "Rate a completed song",
      description = "Keeps the recipe of the song with it. Another rating replaces the first.")
  @ApiResponse(responseCode = "204", description = "Rated")
  @ApiResponse(responseCode = "409", description = "Not completed, or edited")
  void rate(@PathVariable UUID id, @Valid @RequestBody RatingRequest request) {
    Job job = jobs.get(id);
    if (job.state() != JobState.COMPLETED || job.song() == null) {
      throw ApiException.notCompleted();
    }
    if (job.isEdited()) {
      throw ApiException.editedSong();
    }
    ratings.save(Rating.of(job, request.liked(), now()));
  }

  @DeleteMapping(OF_A_SONG)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  @Operation(summary = "Take the rating of a song back")
  void unrate(@PathVariable UUID id) {
    ratings.delete(id);
  }

  @GetMapping(ALL)
  @Operation(summary = "List the ratings, newest first")
  List<Rating> ratings() {
    return ratings.all();
  }

  @GetMapping(ALL + "/export")
  @Operation(summary = "Download the ratings with the recipes of their songs")
  ResponseEntity<RatingExport> exportRatings() {
    return ResponseEntity.ok()
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            ContentDisposition.attachment().filename("ratings.json").build().toString())
        .body(new RatingExport(1, now(), ratings.all()));
  }

  private static Instant now() {
    return Instant.now().truncatedTo(ChronoUnit.MILLIS);
  }
}
