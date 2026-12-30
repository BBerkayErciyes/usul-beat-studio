package io.github.bberkayerciyes.usulbeat.job;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping(JobController.PATH)
@Tag(name = "jobs")
class JobController {

  static final String PATH = "/api/v1/jobs";

  private static final Pattern IDEMPOTENCY_KEY = Pattern.compile("[\\x21-\\x7e]{1,200}");
  private static final int MAX_PAGE_SIZE = 100;

  private final JobService service;
  private final JobStreams streams;

  JobController(JobService service, JobStreams streams) {
    this.service = service;
    this.streams = streams;
  }

  record JobPage(List<JobView> items, int page, int size, long totalItems, long totalPages) {}

  @PostMapping
  @Operation(
      summary = "Make a song or a loop",
      description =
          "Returns at once. Follow the job with its event stream. A repeated Idempotency-Key with"
              + " the same request returns the first job.")
  @ApiResponse(responseCode = "202", description = "Accepted. Location is the job.")
  @ApiResponse(responseCode = "400", description = "Invalid request, unknown style or tempo")
  @ApiResponse(responseCode = "422", description = "Idempotency-Key used with another request")
  @ApiResponse(responseCode = "429", description = "Too many active jobs")
  ResponseEntity<JobView> create(
      @Valid @RequestBody CreateJobRequest request,
      @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey) {
    checkKey(idempotencyKey);
    return accepted(service.create(request.settings(), request.seed(), idempotencyKey));
  }

  record EditRequest(
      @NotNull
          @Schema(
              description =
                  "The whole song with every note, in the form of beat.render.requested.v4.",
              implementation = Object.class)
          JsonNode song) {}

  @PostMapping("/{id}/edits")
  @Operation(
      summary = "Make a new song from edited notes",
      description =
          "The song itself never changes. Tempo, key, length and sounds stay. Otherwise like"
              + " making a song.")
  @ApiResponse(responseCode = "202", description = "Accepted. Location is the new job.")
  @ApiResponse(responseCode = "400", description = "The notes break a rule. The detail names it")
  @ApiResponse(responseCode = "409", description = "Not completed")
  @ApiResponse(responseCode = "422", description = "Idempotency-Key used with another request")
  @ApiResponse(responseCode = "429", description = "Too many active jobs")
  ResponseEntity<JobView> edit(
      @PathVariable UUID id,
      @Valid @RequestBody EditRequest request,
      @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey) {
    checkKey(idempotencyKey);
    return accepted(service.createEdit(id, request.song(), idempotencyKey));
  }

  @GetMapping("/{id}/song")
  @Operation(summary = "Get the notes of an edited song")
  @ApiResponse(
      responseCode = "200",
      content = @Content(mediaType = "application/json", schema = @Schema(type = "object")))
  @ApiResponse(responseCode = "404", description = "No such job, or it was not edited")
  JsonNode song(@PathVariable UUID id) {
    return service.song(id);
  }

  private static void checkKey(String idempotencyKey) {
    if (idempotencyKey != null && !IDEMPOTENCY_KEY.matcher(idempotencyKey).matches()) {
      throw ApiException.invalid(
          "INVALID_IDEMPOTENCY_KEY",
          "Idempotency-Key must have 1 to 200 visible ASCII characters without spaces.");
    }
  }

  private ResponseEntity<JobView> accepted(Job job) {
    return ResponseEntity.accepted()
        .location(URI.create(PATH + "/" + job.id()))
        .body(JobView.of(job));
  }

  @PostMapping("/{id}/stems")
  @Operation(
      summary = "Make the stems of a completed song",
      description = "Returns at once. The field stems of the job says when they are ready.")
  @ApiResponse(responseCode = "202", description = "Asked for, being made, or already there")
  @ApiResponse(responseCode = "409", description = "Not completed, or made by another version")
  @ApiResponse(responseCode = "410", description = "The files of the song are gone")
  ResponseEntity<JobView> stems(@PathVariable UUID id) {
    return accepted(service.requestStems(id));
  }

  @PostMapping("/{id}/save")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  @Operation(
      summary = "Save a completed song",
      description =
          "Copies WAV, MIDI and the recipe into the folder of saved songs, where they stay until"
              + " they are deleted there. Saving again changes nothing.")
  @ApiResponse(responseCode = "204", description = "Saved")
  @ApiResponse(responseCode = "409", description = "Not completed")
  @ApiResponse(responseCode = "410", description = "The files of the song are gone")
  void save(@PathVariable UUID id) {
    service.save(id);
  }

  @GetMapping("/{id}")
  @Operation(summary = "Get a job")
  JobView get(@PathVariable UUID id) {
    return JobView.of(service.get(id));
  }

  @GetMapping
  @Operation(summary = "List jobs, newest first")
  JobPage list(
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size,
      @RequestParam(required = false) JobState state) {
    if (page < 0 || size < 1 || size > MAX_PAGE_SIZE) {
      throw ApiException.invalid(
          "INVALID_PAGE", "page starts at 0 and size is 1 to " + MAX_PAGE_SIZE + ".");
    }
    long total = service.count(state);
    List<JobView> items = service.list(state, page, size).stream().map(JobView::of).toList();
    return new JobPage(items, page, size, total, (total + size - 1) / size);
  }

  @GetMapping(path = "/{id}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
  @Operation(
      summary = "Follow a job",
      description =
          "Server-Sent Events named 'state'. The first one is the current state. The stream closes"
              + " after COMPLETED or FAILED.")
  @ApiResponse(responseCode = "200", description = "Event stream")
  @ApiResponse(responseCode = "204", description = "The client already has the final state")
  ResponseEntity<SseEmitter> events(
      @PathVariable UUID id,
      @RequestHeader(name = "Last-Event-ID", required = false) String lastEventId) {
    Job job = service.get(id);
    if (job.state().isTerminal() && Long.toString(job.version()).equals(lastEventId)) {
      // EventSource reconnects after a normal end. 204 tells it to stop.
      return ResponseEntity.noContent().build();
    }
    return ResponseEntity.ok()
        .header("Cache-Control", "no-store")
        // Proxies such as nginx would otherwise hold events back.
        .header("X-Accel-Buffering", "no")
        .body(streams.open(id));
  }
}
