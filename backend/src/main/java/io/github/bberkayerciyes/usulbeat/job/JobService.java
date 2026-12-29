package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.Style;
import io.github.bberkayerciyes.usulbeat.catalog.StyleCatalog;
import io.github.bberkayerciyes.usulbeat.messaging.Outbox;
import io.github.bberkayerciyes.usulbeat.messaging.SongRequest;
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

@Service
class JobService {

  private static final Logger LOG = LoggerFactory.getLogger(JobService.class);

  private final JobRepository jobs;
  private final StyleCatalog styles;
  private final Outbox outbox;
  private final JobProperties properties;
  private final SecureRandom random = new SecureRandom();

  JobService(JobRepository jobs, StyleCatalog styles, Outbox outbox, JobProperties properties) {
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
    checkLimit();

    Job job =
        Job.queued(
            UUID.randomUUID(),
            song,
            seed != null ? seed : random.nextLong(CreateJobRequest.MAX_SEED + 1),
            properties.modelVersion(),
            now());
    jobs.insert(job, idempotencyKey, hash);
    outbox.add(
        new SongRequest(
            job.id(),
            song.styleId(),
            song.bpm(),
            song.key(),
            song.length().value(),
            job.seed(),
            job.modelVersion()));
    try (var ignored = MDC.putCloseable("jobId", job.id().toString())) {
      LOG.info("Job created: {}, seed {}", song, job.seed());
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
