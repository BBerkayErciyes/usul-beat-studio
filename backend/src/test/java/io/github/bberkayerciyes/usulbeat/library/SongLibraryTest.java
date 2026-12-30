package io.github.bberkayerciyes.usulbeat.library;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;

/** What people do to the folder by hand. The rest is in SavedSongTest. */
class SongLibraryTest {

  @TempDir private Path folder;

  @Test
  void aRecipeWithoutAJobStopsNoOtherSong() throws Exception {
    SongLibrary library = library();
    String first = library.save(recipe(UUID.randomUUID()), List.of(source("one")));
    Path recipe = folder.resolve(first).resolve("recipe.json");
    Files.writeString(recipe, Files.readString(recipe).replaceAll("\"jobId\"[^,]+,", ""));

    UUID job = UUID.randomUUID();
    String second = library.save(recipe(job), List.of(source("two")));
    assertThat(library.save(recipe(job), List.of(source("two")))).isEqualTo(second);
    assertThat(library.all()).extracting(SongLibrary.Entry::id).contains(first, second);
  }

  @Test
  void foldersOfOthersAreNotListed() throws IOException {
    Files.createDirectories(folder.resolve("holiday"));
    Files.createDirectories(folder.resolve("broken"));
    Files.writeString(folder.resolve("broken").resolve("recipe.json"), "{");
    Files.writeString(folder.resolve("notes.txt"), "text");
    assertThat(library().all()).isEmpty();
  }

  private SongLibrary library() {
    return new SongLibrary(new LibraryProperties(folder), JsonMapper.builder().build());
  }

  private static Recipe recipe(UUID job) {
    return new Recipe(job, "dark-atmos-draft", 144, "F", "loop", 7, "song-v3", Map.of(), null);
  }

  private static SongLibrary.Source source(String content) throws Exception {
    byte[] bytes = content.getBytes();
    String sha256 = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    return new SongLibrary.Source(
        "wav", "loop.wav", "audio/wav", sha256, () -> new ByteArrayInputStream(bytes));
  }
}
