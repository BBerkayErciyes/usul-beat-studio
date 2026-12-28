package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.LearnedDrums;
import io.github.bberkayerciyes.usulbeat.catalog.SoundCatalog;
import io.github.bberkayerciyes.usulbeat.catalog.Usul;
import io.github.bberkayerciyes.usulbeat.catalog.UsulCatalog;
import io.github.bberkayerciyes.usulbeat.messaging.BeatEdit;
import io.github.bberkayerciyes.usulbeat.messaging.BeatRequest;
import io.github.bberkayerciyes.usulbeat.messaging.Outbox;
import io.github.bberkayerciyes.usulbeat.messaging.RenderRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

@Service
class JobService {

  private static final Logger LOG = LoggerFactory.getLogger(JobService.class);

  private final JobRepository jobs;
  private final UsulCatalog catalog;
  private final SoundCatalog sounds;
  private final Outbox outbox;
  private final JobProperties properties;
  private final JsonMapper json;
  private final SecureRandom random = new SecureRandom();

  JobService(
      JobRepository jobs,
      UsulCatalog catalog,
      SoundCatalog sounds,
      Outbox outbox,
      JobProperties properties,
      JsonMapper json) {
    this.jobs = jobs;
    this.catalog = catalog;
    this.sounds = sounds;
    this.outbox = outbox;
    this.properties = properties;
    this.json = json;
  }

  /** Saves the job and its outbox row together. Without a seed, one is chosen and stored. */
  @Transactional
  public Job create(
      JobParameters parameters,
      String kit,
      CreateJobRequest.DrumsInput drumsInput,
      Long seed,
      String idempotencyKey) {
    Usul usul = checkAgainstTemplate(parameters);
    LearnedDrums drums = learnedDrums(usul, drumsInput);
    if (kit != null) {
      checkOffered(kit);
    }
    // Parts that a request does not have are left out, so keys from before them still match.
    String hash =
        hash(
            parameters
                + "|"
                + seed
                + (kit == null ? "" : "|" + kit)
                + (drums == null ? "" : "|" + drums));
    var earlier = lockAndFindEarlier(idempotencyKey, hash);
    if (earlier.isPresent()) {
      return earlier.get();
    }
    checkLimit();

    Job job =
        Job.queued(
            UUID.randomUUID(),
            parameters,
            sounds.soundFor(usul, kit == null ? sounds.defaultKit() : kit),
            drums,
            seed != null ? seed : random.nextLong(CreateJobRequest.MAX_SEED + 1),
            properties.modelVersion(),
            null,
            now());
    jobs.insert(job, idempotencyKey, hash);
    outbox.add(settings(job));
    try (var ignored = MDC.putCloseable("jobId", job.id().toString())) {
      LOG.info("Job created: {}, seed {}", parameters, job.seed());
    }
    return job;
  }

  /** Saves an edited beat as a new job with its parent. The parent does not change. */
  @Transactional
  public Job edit(UUID parentId, BeatEdit edit, String idempotencyKey) {
    Job parent = get(parentId);
    String content = json.writeValueAsString(edit);
    String hash = hash("edit|" + parentId + "|" + content);
    var earlier = lockAndFindEarlier(idempotencyKey, hash);
    if (earlier.isPresent()) {
      return earlier.get();
    }
    if (parent.state() != JobState.COMPLETED) {
      throw ApiException.beatNotReady(parent.state());
    }
    if (!isEditable(parent)) {
      throw ApiException.modelVersionChanged(parent.modelVersion());
    }
    Usul usul = catalog.find(parent.parameters().usulId()).orElseThrow();
    EditRules.problem(edit, usul)
        .ifPresent(problem -> {
          throw ApiException.invalid("INVALID_EDIT", problem);
        });
    String kit = edit.kit() == null ? parent.sound().kit() : edit.kit();
    if (!kit.equals(parent.sound().kit())) {
      checkOffered(kit);
    }
    checkLimit();

    Job job =
        Job.queued(
            UUID.randomUUID(),
            parent.parameters(),
            sounds.soundAfterChange(usul, parent.sound(), kit),
            parent.drums(),
            parent.seed(),
            parent.modelVersion(),
            parentId,
            now());
    jobs.insert(job, idempotencyKey, hash);
    jobs.insertEdit(job.id(), content);
    outbox.add(new RenderRequest(settings(job), parentId, edit));
    try (var ignored = MDC.putCloseable("jobId", job.id().toString())) {
      LOG.info("Edit of {} saved with {} events", parentId, edit.events().size());
    }
    return job;
  }

  BeatEdit savedEdit(UUID id) {
    get(id);
    String content = jobs.findEdit(id).orElseThrow(ApiException::editNotFound);
    return json.readValue(content, BeatEdit.class);
  }

  /** The rules and the templates belong to the model version. */
  boolean isEditable(Job job) {
    return job.modelVersion().equals(properties.modelVersion());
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

  private static BeatRequest settings(Job job) {
    JobParameters parameters = job.parameters();
    return new BeatRequest(
        job.id(),
        parameters.usulId(),
        parameters.tempo().quarterNotesPerMinute(),
        parameters.density(),
        parameters.variation(),
        parameters.groove(),
        job.seed(),
        job.modelVersion(),
        job.sound().kit(),
        job.sound().mixPreset(),
        job.drums() == null
            ? null
            : new BeatRequest.Drums(job.drums().style(), job.drums().model()));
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

  boolean isVerified(Job job) {
    return catalog.find(job.parameters().usulId()).map(Usul::verifiedByMusician).orElse(false);
  }

  JobView view(Job job) {
    boolean hasDrumKit =
        catalog.find(job.parameters().usulId()).map(Usul::hasTrapLayer).orElse(false);
    return JobView.of(job, isVerified(job), isEditable(job), hasDrumKit);
  }

  /** Null for the trap rules, and for a rhythm without a drum kit. */
  private LearnedDrums learnedDrums(Usul usul, CreateJobRequest.DrumsInput input) {
    if (input == null) {
      return null;
    }
    if (!usul.hasTrapLayer()) {
      throw ApiException.invalid("DRUMS_NOT_AVAILABLE", usul.id() + " has no drum kit.");
    }
    boolean learned = input.source() == DrumSource.LEARNED;
    if (learned ? !usul.drumStyles().contains(input.style()) : input.style() != null) {
      throw ApiException.invalid(
          "UNKNOWN_DRUM_STYLE",
          "Learned drums need one of these styles: "
              + String.join(", ", usul.drumStyles())
              + ". Trap drums have none.");
    }
    return learned ? sounds.drums(input.style()) : null;
  }

  private void checkOffered(String kit) {
    if (!sounds.isOffered(kit)) {
      throw ApiException.invalid(
          "UNKNOWN_KIT",
          "Unknown kit. Available: "
              + String.join(
                  ", ",
                  sounds.kits().stream()
                      .filter(SoundCatalog.Kit::offered)
                      .map(SoundCatalog.Kit::id)
                      .toList()));
    }
  }

  private Usul checkAgainstTemplate(JobParameters parameters) {
    Usul usul =
        catalog
            .find(parameters.usulId())
            .orElseThrow(() ->
                ApiException.invalid(
                    "UNKNOWN_USUL",
                    "Unknown usulId. Available: "
                        + String.join(", ", catalog.all().stream().map(Usul::id).toList())));
    Usul.TempoRange range = usul.tempo();
    if (!range.contains(parameters.tempo())) {
      throw ApiException.invalid(
          "TEMPO_OUT_OF_RANGE",
          "%d %s notes per minute is outside the range of %s: %d to %d %s notes per minute."
              .formatted(
                  parameters.tempo().bpm(),
                  parameters.tempo().unit().label(),
                  usul.id(),
                  range.min(),
                  range.max(),
                  range.unit().label()));
    }
    return usul;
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
