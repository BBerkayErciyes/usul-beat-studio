package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.MixPreset;
import io.github.bberkayerciyes.usulbeat.catalog.SoundCatalog;
import io.github.bberkayerciyes.usulbeat.storage.ArtifactStorage;
import io.github.bberkayerciyes.usulbeat.storage.StorageException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * The sounds that the worker used, for the preview in the browser. beat.json names the checksum.
 */
@RestController
@Tag(name = "kits")
class KitController {

  private static final Logger LOG = LoggerFactory.getLogger(KitController.class);
  private static final Pattern SHA256 = Pattern.compile("[0-9a-f]{64}");

  private static final String INDEX = "kits/index.json";

  private final ArtifactStorage storage;
  private final SoundCatalog sounds;
  private final JsonMapper json;

  KitController(ArtifactStorage storage, SoundCatalog sounds, JsonMapper json) {
    this.storage = storage;
    this.sounds = sounds;
    this.json = json;
  }

  record KitView(
      String id,
      @Schema(description = "False: only for older beats.") boolean offered,
      @Schema(description = "Beats with trap drums get a mix preset.") boolean presets,
      @Schema(description = "Address of its files. Missing until a worker has stored the kit.")
          @Nullable String sha256) {}

  record KitList(String defaultKit, MixPreset defaultPreset, List<KitView> kits) {}

  record Index(Map<String, String> kits) {}

  @GetMapping("/api/v1/kits")
  @Operation(summary = "List the kits, with the default kit and the default mix preset")
  ResponseEntity<KitList> list() {
    Map<String, String> stored = stored();
    List<KitView> kits =
        sounds.kits().stream()
            .map(kit -> new KitView(kit.id(), kit.offered(), kit.presets(), stored.get(kit.id())))
            .toList();
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noCache())
        .body(new KitList(sounds.defaultKit(), sounds.defaultPreset(), kits));
  }

  /** The worker makes the kits, so it knows the checksums. New beats do not need them. */
  private Map<String, String> stored() {
    try {
      Optional<ArtifactStorage.ObjectInfo> info = storage.find(INDEX);
      if (info.isEmpty()) {
        return Map.of();
      }
      try (InputStream content = storage.open(INDEX, 0, info.get().size() - 1)) {
        return json.readValue(content, Index.class).kits();
      }
    } catch (StorageException | JacksonException | IOException e) {
      LOG.warn("The list of stored kits cannot be read: {}", e.toString());
      return Map.of();
    }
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
