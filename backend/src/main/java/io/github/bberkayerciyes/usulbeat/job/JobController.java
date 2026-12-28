package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.messaging.BeatEdit;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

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
      summary = "Create a beat",
      description =
          "Returns at once. Follow the job with its event stream. A repeated Idempotency-Key with"
              + " the same request returns the first job.")
  @ApiResponse(responseCode = "202", description = "Accepted. Location is the job.")
  @ApiResponse(
      responseCode = "400",
      description = "Invalid request, unknown usul, tempo, kit or drums")
  @ApiResponse(responseCode = "422", description = "Idempotency-Key used with another request")
  @ApiResponse(responseCode = "429", description = "Too many active jobs")
  ResponseEntity<JobView> create(
      @Valid @RequestBody CreateJobRequest request,
      @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey) {
    checkKey(idempotencyKey);
    return accepted(
        service.create(
            request.parameters(), request.kit(), request.drums(), request.seed(), idempotencyKey));
  }

  @PostMapping("/{id}/edits")
  @Operation(
      summary = "Save an edited version of a beat as a new beat",
      description =
          "The original does not change. The new job renders the given events, nothing is"
              + " generated. Without a kit it keeps the one of the original. Repeats and limits work as for a new beat.")
  @ApiResponse(responseCode = "202", description = "Accepted. Location is the new job.")
  @ApiResponse(responseCode = "400", description = "Events, sound controls or kit are not valid")
  @ApiResponse(responseCode = "404", description = "There is no beat with this id")
  @ApiResponse(
      responseCode = "409",
      description = "The beat is not completed, or another model version made it")
  @ApiResponse(responseCode = "422", description = "Idempotency-Key used with another request")
  @ApiResponse(responseCode = "429", description = "Too many active jobs")
  ResponseEntity<JobView> edit(
      @PathVariable UUID id,
      @Valid @RequestBody BeatEdit request,
      @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey) {
    checkKey(idempotencyKey);
    return accepted(service.edit(id, request, idempotencyKey));
  }

  @GetMapping("/{id}/edit")
  @Operation(
      summary = "Get the events and sound controls that were saved for an edited beat",
      description = "Exists for a failed job too, so it can be sent again.")
  @ApiResponse(responseCode = "200", description = "What was sent")
  @ApiResponse(responseCode = "404", description = "No such beat, or it was generated")
  BeatEdit savedEdit(@PathVariable UUID id) {
    return service.savedEdit(id);
  }

  private static void checkKey(String idempotencyKey) {
    if (idempotencyKey != null && !IDEMPOTENCY_KEY.matcher(idempotencyKey).matches()) {
      throw ApiException.invalid(
          "INVALID_IDEMPOTENCY_KEY",
          "Idempotency-Key must have 1 to 200 visible ASCII characters without spaces.");
    }
  }

  private ResponseEntity<JobView> accepted(Job job) {
    return ResponseEntity.accepted().location(URI.create(PATH + "/" + job.id())).body(view(job));
  }

  @GetMapping("/{id}")
  @Operation(summary = "Get a job")
  JobView get(@PathVariable UUID id) {
    return view(service.get(id));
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
    List<JobView> items = service.list(state, page, size).stream().map(this::view).toList();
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

  private JobView view(Job job) {
    return service.view(job);
  }
}
