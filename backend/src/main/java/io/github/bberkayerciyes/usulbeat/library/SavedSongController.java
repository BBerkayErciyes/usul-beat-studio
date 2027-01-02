package io.github.bberkayerciyes.usulbeat.library;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(SavedSongController.PATH)
@Tag(name = "saved songs")
class SavedSongController {

  static final String PATH = "/api/v1/saved-songs";

  private final SongLibrary library;

  SavedSongController(SongLibrary library) {
    this.library = library;
  }

  record SavedSongView(
      String id,
      UUID jobId,
      Instant savedAt,
      String styleId,
      int bpm,
      String key,
      String length,
      long seed,
      String modelVersion,
      @Schema(description = "Only the layers that are not on auto.") Map<String, String> layers,
      @Schema(description = "Its notes were edited, so the settings alone do not make it again.")
          boolean edited,
      @Schema(description = "Missing when the song has no words.") @Nullable Lyrics lyrics,
      List<SavedFileView> files) {}

  record SavedFileView(
      @Schema(allowableValues = {"wav", "loop", "midi"}) String type,
      String url,
      String contentType,
      long sizeBytes) {}

  @GetMapping
  @Operation(summary = "List the saved songs, newest first")
  List<SavedSongView> list() {
    return library.all().stream().map(this::view).toList();
  }

  @GetMapping("/{id}/files/{type}")
  @Operation(summary = "Download a file of a saved song", description = "Supports byte ranges.")
  @ApiResponse(
      responseCode = "200",
      content = @Content(mediaType = "*/*", schema = @Schema(type = "string", format = "binary")))
  ResponseEntity<Resource> download(@PathVariable String id, @PathVariable String type) {
    SongLibrary.Entry entry = library.find(id).orElseThrow(SavedSongController::notFound);
    SavedSong.SavedFile file =
        entry.song().files().stream()
            .filter(each -> each.type().equals(type))
            .findFirst()
            .orElseThrow(SavedSongController::notFound);
    Path path = library.file(entry, file).orElseThrow(SavedSongController::notFound);
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType(file.contentType()))
        .eTag("\"" + file.sha256() + "\"")
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            ContentDisposition.attachment()
                .filename(entry.id() + "-" + file.name())
                .build()
                .toString())
        .body(new FileSystemResource(path));
  }

  @PutMapping("/{id}/lyrics")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  @Operation(
      summary = "Save the words of a saved song",
      description = "They replace the earlier ones. Without any part they are deleted.")
  void saveLyrics(@PathVariable String id, @Valid @RequestBody Lyrics lyrics) {
    if (!library.saveLyrics(id, lyrics)) {
      throw notFound();
    }
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  @Operation(summary = "Delete a saved song with its files and words for good")
  void delete(@PathVariable String id) {
    if (!library.delete(id)) {
      throw notFound();
    }
  }

  private SavedSongView view(SongLibrary.Entry entry) {
    Recipe recipe = entry.song().recipe();
    return new SavedSongView(
        entry.id(),
        recipe.jobId(),
        entry.song().savedAt(),
        recipe.styleId(),
        recipe.bpm(),
        recipe.key(),
        recipe.length(),
        recipe.seed(),
        recipe.modelVersion(),
        SongLibrary.layers(entry.song()),
        recipe.song() != null && !recipe.song().isNull(),
        library.lyrics(entry).orElse(null),
        entry.song().files().stream()
            .filter(file -> library.file(entry, file).isPresent())
            .map(file ->
                new SavedFileView(
                    file.type(),
                    PATH + "/" + entry.id() + "/files/" + file.type(),
                    file.contentType(),
                    file.sizeBytes()))
            .toList());
  }

  private static ErrorResponseException notFound() {
    ProblemDetail problem =
        ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "There is no such saved song.");
    problem.setProperty("code", "SAVED_SONG_NOT_FOUND");
    return new ErrorResponseException(HttpStatus.NOT_FOUND, problem, null);
  }
}
