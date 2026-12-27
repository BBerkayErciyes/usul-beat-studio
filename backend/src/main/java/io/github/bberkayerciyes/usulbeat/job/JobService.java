package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.Usul;
import io.github.bberkayerciyes.usulbeat.catalog.UsulCatalog;
import io.github.bberkayerciyes.usulbeat.messaging.BeatRequest;
import io.github.bberkayerciyes.usulbeat.messaging.Outbox;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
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
  private final UsulCatalog catalog;
  private final Outbox outbox;
  private final JobProperties properties;
  private final SecureRandom random = new SecureRandom();

  JobService(JobRepository jobs, UsulCatalog catalog, Outbox outbox, JobProperties properties) {
    this.jobs = jobs;
    this.catalog = catalog;
    this.outbox = outbox;
    this.properties = properties;
  }

  /** Saves the job and its outbox row together. Without a seed, one is chosen and stored. */
  @Transactional
  public Job create(JobParameters parameters, Long seed, String idempotencyKey) {
    checkAgainstTemplate(parameters);
    String hash = hash(parameters, seed);
    jobs.lockCreation();

    if (idempotencyKey != null) {
      var earlier = jobs.findByIdempotencyKey(idempotencyKey);
      if (earlier.isPresent()) {
        if (!earlier.get().requestHash().equals(hash)) {
          throw ApiException.idempotencyKeyReused();
        }
        return get(earlier.get().jobId());
      }
    }
    if (jobs.countOpen() >= properties.maxActive()) {
      throw ApiException.tooManyJobs(properties.maxActive());
    }

    Job job =
        Job.queued(
            UUID.randomUUID(),
            parameters,
            seed != null ? seed : random.nextLong(CreateJobRequest.MAX_SEED + 1),
            properties.modelVersion(),
            // PostgreSQL stores microseconds.
            Instant.now().truncatedTo(ChronoUnit.MICROS));
    jobs.insert(job, idempotencyKey, hash);
    outbox.add(
        new BeatRequest(
            job.id(),
            parameters.usulId(),
            parameters.tempo().quarterNotesPerMinute(),
            parameters.density(),
            parameters.variation(),
            parameters.groove(),
            job.seed(),
            job.modelVersion()));
    try (var ignored = MDC.putCloseable("jobId", job.id().toString())) {
      LOG.info("Job created: {}, seed {}", parameters, job.seed());
    }
    return job;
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

  private void checkAgainstTemplate(JobParameters parameters) {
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
  }

  private static String hash(JobParameters parameters, Long seed) {
    try {
      byte[] text = (parameters + "|" + seed).getBytes(StandardCharsets.UTF_8);
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
