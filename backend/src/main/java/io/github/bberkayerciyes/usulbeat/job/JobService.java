package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.Style;
import io.github.bberkayerciyes.usulbeat.catalog.StyleCatalog;
import io.github.bberkayerciyes.usulbeat.library.Recipe;
import io.github.bberkayerciyes.usulbeat.library.SongLibrary;
import io.github.bberkayerciyes.usulbeat.messaging.Outbox;
import io.github.bberkayerciyes.usulbeat.messaging.SongRequest;
import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent.StoredFile;
import io.github.bberkayerciyes.usulbeat.storage.ArtifactStorage;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
class JobService {

  private static final Logger LOG = LoggerFactory.getLogger(JobService.class);

  private static final List<String> PLAYING =
      List.of("kick", "snare", "hats", "808", "pad", "atmosphere", "melody");
  // Silent on auto in some styles.
  private static final List<String> EXTRA = List.of("counter", "texture");

  // Which groove plays. It is chosen as a layer is, but it cannot be off.
  /** These are always decided: silence is not one of their values. */
  private static final Set<String> NEVER_OFF = Set.of("rhythm", "finish");

  private final JobRepository jobs;
  private final StyleCatalog styles;
  private final Outbox outbox;
  private final ArtifactStorage storage;
  private final SongLibrary library;
  private final JobProperties properties;
  private final SecureRandom random = new SecureRandom();

  JobService(
      JobRepository jobs,
      StyleCatalog styles,
      Outbox outbox,
      ArtifactStorage storage,
      SongLibrary library,
      JobProperties properties) {
    this.storage = storage;
    this.library = library;
    this.jobs = jobs;
    this.styles = styles;
    this.outbox = outbox;
    this.properties = properties;
  }

  /** Saves the job and its outbox row together. Without a seed, one is chosen and stored. */
  @Transactional
  public Job create(SongSettings song, Long seed, String idempotencyKey) {
    checkAgainstStyle(song);
    String hash = hash(song + "|" + seed);
    var earlier = lockAndFindEarlier(idempotencyKey, hash);
    if (earlier.isPresent()) {
      return earlier.get();
    }
    long used = seed != null ? seed : random.nextLong(CreateJobRequest.MAX_SEED + 1);
    return add(null, song, used, null, idempotencyKey, hash);
  }

  /**
   * Makes a new song from the notes of another one. The other song stays as it is. Its files are
   * not needed, so they can be gone.
   */
  @Transactional
  public Job createEdit(UUID parentId, JsonNode notes, String idempotencyKey) {
    Job parent = get(parentId);
    if (parent.state() != JobState.COMPLETED || parent.song() == null) {
      throw ApiException.notCompleted();
    }
    SongRules.check(notes, parent.song());
    String hash = hash("edit|" + parentId + "|" + notes);
    var earlier = lockAndFindEarlier(idempotencyKey, hash);
    if (earlier.isPresent()) {
      return earlier.get();
    }
    return add(parentId, parent.song(), parent.seed(), notes, idempotencyKey, hash);
  }

  private Job add(
      UUID parentId,
      SongSettings song,
      long seed,
      JsonNode notes,
      String idempotencyKey,
      String hash) {
    checkLimit();
    Job job = Job.queued(UUID.randomUUID(), parentId, song, seed, properties.modelVersion(), now());
    jobs.insert(job, idempotencyKey, hash);
    if (notes != null) {
      jobs.insertSong(job.id(), notes);
    }
    outbox.add(request(job, notes));
    try (var ignored = MDC.putCloseable("jobId", job.id().toString())) {
      LOG.info("Job created: {}, seed {}, edited from {}", song, job.seed(), parentId);
    }
    return job;
  }

  /** The notes of an edited song. */
  JsonNode song(UUID id) {
    get(id);
    return jobs.findSong(id).orElseThrow(ApiException::notEdited);
  }

  private SongRequest request(Job job, JsonNode notes) {
    SongSettings song = job.song();
    Map<String, String> layers = new LinkedHashMap<>();
    for (Style.Layer layer : styles.find(song.styleId()).orElseThrow().layers()) {
      layers.put(layer.id(), song.layers().getOrDefault(layer.id(), SongSettings.AUTO));
    }
    return new SongRequest(
        job.id(),
        song.styleId(),
        song.bpm(),
        song.key(),
        song.length().value(),
        job.seed(),
        job.modelVersion(),
        layers,
        notes);
  }

  /** Asking again while they are made, or when they exist, changes nothing. */
  @Transactional
  public Job requestStems(UUID id) {
    Job job = completedSong(id);
    if (job.stemsState() == StemsState.MAKING || job.stemsState() == StemsState.READY) {
      return job;
    }
    if (!job.modelVersion().equals(properties.modelVersion())) {
      throw ApiException.otherVersion();
    }
    Job asked = job.withStems(StemsState.MAKING, null, now());
    jobs.update(asked);
    outbox.addStems(request(asked, jobs.findSong(id).orElse(null)));
    return asked;
  }

  /**
   * Copies the song into the library. The row stays locked meanwhile, so that its files are not
   * deleted in the middle of it.
   */
  @Transactional
  public Job save(UUID id) {
    Job job = completedSong(id);
    SongSettings song = job.song();
    boolean isLoop = song.length() == SongLength.LOOP;
    List<SongLibrary.Source> files = new ArrayList<>();
    files.add(source(job, ArtifactType.WAV, isLoop ? "loop.wav" : "song.wav", job.files().wav()));
    if (job.files().loop() != null) {
      files.add(source(job, ArtifactType.LOOP, "loop.wav", job.files().loop()));
    }
    files.add(source(job, ArtifactType.MIDI, "song.mid", job.files().midi()));
    library.save(
        new Recipe(
            id,
            song.styleId(),
            song.bpm(),
            song.key(),
            song.length().value(),
            job.seed(),
            job.modelVersion(),
            song.layers(),
            jobs.findSong(id).orElse(null)),
        files);
    return job;
  }

  private SongLibrary.Source source(Job job, ArtifactType type, String name, StoredFile file) {
    return new SongLibrary.Source(
        type.path(),
        name,
        type.contentType().toString(),
        file.sha256(),
        () -> storage.open(type.key(job.id()), 0, file.size() - 1));
  }

  private Job completedSong(UUID id) {
    Job job = jobs.findAndLock(id).orElseThrow(ApiException::jobNotFound);
    if (job.state() != JobState.COMPLETED || job.song() == null) {
      throw ApiException.notCompleted();
    }
    if (!job.hasFiles()) {
      throw ApiException.filesDeleted();
    }
    return job;
  }

  /** Jobs are created one after another until the transaction ends. */
  private Optional<Job> lockAndFindEarlier(String idempotencyKey, String hash) {
    jobs.lockCreation();
    if (idempotencyKey == null) {
      return Optional.empty();
    }
    return jobs.findByIdempotencyKey(idempotencyKey)
        .map(earlier -> {
          if (!earlier.requestHash().equals(hash)) {
            throw ApiException.idempotencyKeyReused();
          }
          return get(earlier.jobId());
        });
  }

  private void checkLimit() {
    if (jobs.countOpen() >= properties.maxActive()) {
      throw ApiException.tooManyJobs(properties.maxActive());
    }
  }

  private static Instant now() {
    // PostgreSQL stores microseconds.
    return Instant.now().truncatedTo(ChronoUnit.MICROS);
  }

  Job get(UUID id) {
    return jobs.find(id).orElseThrow(ApiException::jobNotFound);
  }

  List<Job> list(JobState state, int page, int size) {
    return jobs.list(state, size, (long) page * size);
  }

  long count(JobState state) {
    return jobs.count(state);
  }

  private void checkAgainstStyle(SongSettings song) {
    Style style =
        styles
            .find(song.styleId())
            .orElseThrow(() ->
                ApiException.invalid(
                    "UNKNOWN_STYLE",
                    "Unknown styleId. Available: "
                        + String.join(", ", styles.all().stream().map(Style::id).toList())));
    if (song.bpm() != null && !style.tempo().contains(song.bpm())) {
      throw ApiException.invalid(
          "TEMPO_OUT_OF_RANGE",
          "%d BPM is outside the range of %s: %d to %d."
              .formatted(song.bpm(), style.id(), style.tempo().min(), style.tempo().max()));
    }
    checkLayers(song.layers(), style);
  }

  private static void checkLayers(Map<String, String> chosen, Style style) {
    Map<String, List<String>> offered = new HashMap<>();
    style.layers().forEach(layer -> offered.put(layer.id(), layer.sounds()));
    chosen.forEach((layer, sound) -> {
      if (!offered.containsKey(layer)) {
        throw ApiException.invalid("UNKNOWN_LAYER", "The style has no such layer.");
      }
      boolean canBeOff = !NEVER_OFF.contains(layer);
      if (!(canBeOff && sound.equals(SongSettings.OFF)) && !offered.get(layer).contains(sound)) {
        throw ApiException.invalid(
            "UNKNOWN_SOUND",
            "The layer %s offers auto, %s%s."
                .formatted(layer, canBeOff ? "off, " : "", String.join(", ", offered.get(layer))));
      }
    });
    boolean silent =
        PLAYING.stream().allMatch(layer -> SongSettings.OFF.equals(chosen.get(layer)))
            && EXTRA.stream()
                .allMatch(
                    layer -> chosen.getOrDefault(layer, SongSettings.OFF).equals(SongSettings.OFF));
    if (silent) {
      throw ApiException.invalid("NOTHING_TO_PLAY", "At least one layer must play.");
    }
  }

  private static String hash(String request) {
    try {
      byte[] text = request.getBytes(StandardCharsets.UTF_8);
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
