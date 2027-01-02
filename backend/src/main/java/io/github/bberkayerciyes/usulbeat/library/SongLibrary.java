package io.github.bberkayerciyes.usulbeat.library;

import io.github.bberkayerciyes.usulbeat.library.SavedSong.SavedFile;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.DirectoryNotEmptyException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * The folder is the only truth: there is no table. So it can be copied, and it survives an empty
 * database. A folder without a readable recipe is somebody else's and is left alone.
 */
@Component
public class SongLibrary {

  private static final Logger LOG = LoggerFactory.getLogger(SongLibrary.class);
  private static final String RECIPE = "recipe.json";
  private static final String LYRICS = "lyrics.json";
  private static final Pattern ID = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_-]{0,150}");

  private final Path root;
  private final JsonMapper json;
  private final Deletion deletion;

  @Autowired
  SongLibrary(LibraryProperties properties, JsonMapper json) {
    this(properties, json, Files::deleteIfExists);
  }

  SongLibrary(LibraryProperties properties, JsonMapper json, Deletion deletion) {
    this.root = properties.directory().toAbsolutePath().normalize();
    this.json = json;
    this.deletion = deletion;
  }

  /** Can fail for a file that another program has open. */
  interface Deletion {
    boolean delete(Path path) throws IOException;
  }

  /** A file to copy. The checksum is compared with what arrives. */
  public record Source(
      String type, String name, String contentType, String sha256, Supplier<InputStream> content) {}

  record Entry(String id, SavedSong song) {}

  /**
   * Copies the files and writes the recipe. The folder gets its name at the end, so a half song is
   * never listed. A song that is already saved stays as it is. Returns the id.
   */
  public synchronized String save(Recipe recipe, List<Source> sources) {
    Optional<Entry> earlier = find(recipe.jobId());
    if (earlier.isPresent()) {
      return earlier.get().id();
    }
    Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
    String id =
        free(
            "%s-%s-seed%d-%s"
                .formatted(
                    now.atOffset(ZoneOffset.UTC).toLocalDate(),
                    recipe.styleId(),
                    recipe.seed(),
                    recipe.jobId().toString().substring(0, 8)));
    Path draft = root.resolve("." + id + ".part");
    List<String> written = new ArrayList<>();
    try {
      Files.createDirectories(draft);
      List<SavedFile> files = new ArrayList<>();
      for (Source source : sources) {
        written.add(source.name());
        files.add(copy(source, draft.resolve(source.name())));
      }
      written.add(RECIPE);
      var song = new SavedSong(1, now, sorted(recipe), files);
      Files.writeString(
          draft.resolve(RECIPE), json.writerWithDefaultPrettyPrinter().writeValueAsString(song));
      Files.move(draft, root.resolve(id));
    } catch (IOException | RuntimeException e) {
      remove(draft, written);
      throw new LibraryException("cannot save the song", e);
    }
    LOG.info("Saved as {}", id);
    return id;
  }

  /** A deleted song leaves its folder behind when somebody has put files into it. */
  private String free(String id) {
    String name = id;
    for (int number = 2; Files.exists(root.resolve(name)); number++) {
      name = id + "-" + number;
    }
    return name;
  }

  private static Recipe sorted(Recipe recipe) {
    return new Recipe(
        recipe.jobId(),
        recipe.styleId(),
        recipe.bpm(),
        recipe.key(),
        recipe.length(),
        recipe.seed(),
        recipe.modelVersion(),
        new TreeMap<>(recipe.layers()),
        recipe.song());
  }

  private static SavedFile copy(Source source, Path target) throws IOException {
    MessageDigest digest = sha256();
    long size;
    try (InputStream content = new DigestInputStream(source.content().get(), digest);
        OutputStream file = Files.newOutputStream(target)) {
      size = content.transferTo(file);
    }
    String sha256 = HexFormat.of().formatHex(digest.digest());
    if (!sha256.equals(source.sha256())) {
      throw new IOException(source.name() + " is damaged");
    }
    return new SavedFile(source.type(), source.name(), source.contentType(), size, sha256);
  }

  /** Newest first. */
  List<Entry> all() {
    if (!Files.isDirectory(root)) {
      return List.of();
    }
    try (Stream<Path> folders = Files.list(root)) {
      return folders
          .map(folder -> find(folder.getFileName().toString()))
          .flatMap(Optional::stream)
          .sorted(
              Comparator.comparing((Entry entry) -> entry.song().savedAt())
                  .thenComparing(Entry::id)
                  .reversed())
          .toList();
    } catch (IOException e) {
      throw new LibraryException("cannot read the saved songs", e);
    }
  }

  private Optional<Entry> find(UUID jobId) {
    return all().stream().filter(entry -> jobId.equals(entry.song().recipe().jobId())).findFirst();
  }

  /** The id comes from a URL, so it must be the plain name of a folder. */
  Optional<Entry> find(String id) {
    if (!ID.matcher(id).matches()) {
      return Optional.empty();
    }
    Path recipe = root.resolve(id).resolve(RECIPE);
    try {
      SavedSong song = json.readValue(Files.readString(recipe), SavedSong.class);
      return song.recipe() == null || song.savedAt() == null || song.files() == null
          ? Optional.empty()
          : Optional.of(new Entry(id, song));
    } catch (NoSuchFileException e) {
      return Optional.empty();
    } catch (IOException | JacksonException e) {
      LOG.warn("{} has no readable recipe and is not listed", id);
      return Optional.empty();
    }
  }

  /** The recipe can be edited by hand, so a name in it must not lead out of the folder. */
  Optional<Path> file(Entry entry, SavedFile file) {
    Path folder = root.resolve(entry.id());
    Path path = folder.resolve(file.name()).normalize();
    return folder.equals(path.getParent()) && Files.isRegularFile(path)
        ? Optional.of(path)
        : Optional.empty();
  }

  /** Empty for a song without words, and for a file that somebody has broken by hand. */
  Optional<Lyrics> lyrics(Entry entry) {
    try {
      Lyrics lyrics =
          json.readValue(Files.readString(root.resolve(entry.id()).resolve(LYRICS)), Lyrics.class);
      return lyrics.flow() == null || lyrics.parts() == null
          ? Optional.empty()
          : Optional.of(lyrics);
    } catch (NoSuchFileException e) {
      return Optional.empty();
    } catch (IOException | JacksonException e) {
      LOG.warn("The lyrics of {} cannot be read", entry.id());
      return Optional.empty();
    }
  }

  /** Replaces the words of a song. Without any part the file goes. False if there is no song. */
  synchronized boolean saveLyrics(String id, Lyrics lyrics) {
    if (find(id).isEmpty()) {
      return false;
    }
    Path file = root.resolve(id).resolve(LYRICS);
    Path draft = root.resolve(id).resolve(LYRICS + ".part");
    try {
      if (lyrics.parts().isEmpty()) {
        Files.deleteIfExists(file);
      } else {
        // The old words stay until the new ones are written.
        Files.writeString(draft, json.writerWithDefaultPrettyPrinter().writeValueAsString(lyrics));
        Files.move(draft, file, StandardCopyOption.REPLACE_EXISTING);
      }
    } catch (IOException | RuntimeException e) {
      remove(draft);
      throw new LibraryException("cannot save the lyrics", e);
    }
    return true;
  }

  private static void remove(Path draft) {
    try {
      Files.deleteIfExists(draft);
    } catch (IOException e) {
      LOG.warn("Cannot delete {}", draft.getFileName(), e);
    }
  }

  /** Deletes what was written here. Files that somebody has added keep the folder alive. */
  synchronized boolean delete(String id) {
    Optional<Entry> found = find(id);
    if (found.isEmpty()) {
      return false;
    }
    Path folder = root.resolve(id);
    List<String> names = new ArrayList<>();
    found.get().song().files().stream()
        .filter(file -> file(found.get(), file).isPresent())
        .forEach(file -> names.add(file.name()));
    names.add(LYRICS);
    // Last, so that a song which cannot be deleted now is still listed and can be deleted later.
    names.add(RECIPE);
    if (!remove(folder, names)) {
      throw new LibraryException("cannot delete the song", null);
    }
    LOG.info("Deleted {}", id);
    return true;
  }

  private boolean remove(Path folder, List<String> names) {
    try {
      for (String name : names) {
        deletion.delete(folder.resolve(name));
      }
      deletion.delete(folder);
      return true;
    } catch (DirectoryNotEmptyException e) {
      LOG.info("{} has other files too and stays", folder.getFileName());
      return true;
    } catch (IOException e) {
      LOG.warn("Cannot delete {}", folder.getFileName(), e);
      return false;
    }
  }

  private static MessageDigest sha256() {
    try {
      return MessageDigest.getInstance("SHA-256");
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  static Map<String, String> layers(SavedSong song) {
    return song.recipe().layers() == null ? Map.of() : song.recipe().layers();
  }
}
