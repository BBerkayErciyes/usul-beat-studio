package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.storage.ArtifactStorage;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.Duration;
import java.util.regex.Pattern;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * The sounds that the worker used, for the preview in the browser. beat.json names the checksum.
 */
@RestController
@Tag(name = "kits")
class KitController {

  private static final Pattern SHA256 = Pattern.compile("[0-9a-f]{64}");

  private final ArtifactStorage storage;

  KitController(ArtifactStorage storage) {
    this.storage = storage;
  }

  @GetMapping("/api/v1/kits/{sha256}/kit.json")
  @Operation(summary = "Which sounds a kit has and where they are in kit.wav")
  @ApiResponse(
      responseCode = "200",
      content = @Content(mediaType = "application/json", schema = @Schema(type = "object")))
  @ApiResponse(responseCode = "404", description = "No stored beat uses this kit")
  ResponseEntity<InputStreamResource> description(@PathVariable String sha256, HttpMethod method) {
    return file(sha256, "kit.json", MediaType.APPLICATION_JSON, method);
  }

  @GetMapping("/api/v1/kits/{sha256}/kit.wav")
  @Operation(summary = "All sounds of a kit, one after another")
  @ApiResponse(
      responseCode = "200",
      content =
          @Content(mediaType = "audio/wav", schema = @Schema(type = "string", format = "binary")))
  @ApiResponse(responseCode = "404", description = "No stored beat uses this kit")
  ResponseEntity<InputStreamResource> sounds(@PathVariable String sha256, HttpMethod method) {
    return file(sha256, "kit.wav", MediaType.parseMediaType("audio/wav"), method);
  }

  private ResponseEntity<InputStreamResource> file(
      String sha256, String name, MediaType type, HttpMethod method) {
    if (!SHA256.matcher(sha256).matches()) {
      throw ApiException.kitNotFound();
    }
    String key = "kits/" + sha256 + "/" + name;
    ArtifactStorage.ObjectInfo info = storage.find(key).orElseThrow(ApiException::kitNotFound);
    var response =
        ResponseEntity.ok()
            .contentType(type)
            .contentLength(info.size())
            .eTag(info.etag())
            // The checksum is in the address, so the content cannot change.
            .cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
    return method == HttpMethod.HEAD
        ? response.build()
        : response.body(new InputStreamResource(storage.open(key, 0, info.size() - 1)));
  }
}
