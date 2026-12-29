package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.storage.ArtifactStorage;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.List;
import java.util.UUID;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpRange;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/** Streams artifacts from the storage, so clients never see a storage address or key. */
@RestController
@Tag(name = "jobs")
class ArtifactController {

  private final JobService service;
  private final ArtifactStorage storage;

  ArtifactController(JobService service, ArtifactStorage storage) {
    this.service = service;
    this.storage = storage;
  }

  @GetMapping(JobController.PATH + "/{id}/artifacts/{type}")
  @Operation(
      summary = "Download a file of a job",
      description =
          "The loop of a song exists before the song is completed. Supports a single byte range. A"
              + " request for several gets the whole file.")
  @ApiResponse(
      responseCode = "200",
      content = @Content(mediaType = "*/*", schema = @Schema(type = "string", format = "binary")))
  @ApiResponse(responseCode = "206", description = "The requested range")
  @ApiResponse(responseCode = "409", description = "The job is not completed")
  @ApiResponse(responseCode = "410", description = "The song was not saved, its files are gone")
  @ApiResponse(responseCode = "416", description = "The range is outside the file")
  ResponseEntity<InputStreamResource> download(
      @PathVariable UUID id,
      @PathVariable ArtifactType type,
      @RequestHeader(name = HttpHeaders.RANGE, required = false) String range,
      @RequestHeader(name = HttpHeaders.IF_RANGE, required = false) String ifRange,
      HttpMethod method) {
    Job job = service.get(id);
    if (!job.filesState().available()) {
      throw ApiException.filesDeleted();
    }
    if (!type.isOf(job)) {
      if (job.state() != JobState.COMPLETED) {
        throw ApiException.artifactNotReady(job.state());
      }
      throw ApiException.noSuchArtifact();
    }

    String key = type.key(id);
    ArtifactStorage.ObjectInfo file = storage.info(key);
    // If-Range: a partial answer is only wanted when the file is still the same.
    HttpRange part = ifRange == null || ifRange.equals(file.etag()) ? singleRange(range) : null;
    long first = part == null ? 0 : part.getRangeStart(file.size());
    if (part != null && first >= file.size()) {
      throw ApiException.rangeNotSatisfiable(file.size());
    }
    long last = part == null ? file.size() - 1 : part.getRangeEnd(file.size());

    var response =
        ResponseEntity.status(part == null ? HttpStatus.OK : HttpStatus.PARTIAL_CONTENT)
            .contentType(type.contentType())
            .contentLength(last - first + 1)
            .eTag(file.etag())
            .header(HttpHeaders.ACCEPT_RANGES, "bytes")
            .header(
                HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment().filename(type.fileName(job)).build().toString());
    if (part != null) {
      response.header(
          HttpHeaders.CONTENT_RANGE, "bytes %d-%d/%d".formatted(first, last, file.size()));
    }
    return method == HttpMethod.HEAD
        ? response.build()
        : response.body(new InputStreamResource(storage.open(key, first, last)));
  }

  /** RFC 9110 lets a server ignore a Range header that it cannot read or does not support. */
  private static HttpRange singleRange(String header) {
    if (header == null) {
      return null;
    }
    try {
      List<HttpRange> ranges = HttpRange.parseRanges(header);
      return ranges.size() == 1 ? ranges.getFirst() : null;
    } catch (IllegalArgumentException e) {
      return null;
    }
  }
}
