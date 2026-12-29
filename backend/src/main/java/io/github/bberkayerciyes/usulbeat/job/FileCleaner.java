package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.storage.ArtifactStorage;
import io.github.bberkayerciyes.usulbeat.storage.StorageException;
import java.util.Arrays;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Deletes the files of songs that were not saved. The rows are marked in the transaction that
 * completes the next song, so nothing is forgotten when the storage is down at that moment.
 */
@Component
class FileCleaner {

  private static final Logger LOG = LoggerFactory.getLogger(FileCleaner.class);

  private final JobRepository jobs;
  private final ArtifactStorage storage;

  FileCleaner(JobRepository jobs, ArtifactStorage storage) {
    this.jobs = jobs;
    this.storage = storage;
  }

  @Scheduled(fixedDelayString = "${usul.jobs.cleanup-interval}")
  @Transactional
  public void deleteExpiredFiles() {
    for (UUID id : jobs.findExpiredAndLock()) {
      try {
        storage.delete(Arrays.stream(ArtifactType.values()).map(type -> type.key(id)).toList());
      } catch (StorageException e) {
        LOG.warn("The files of job {} are deleted later: {}", id, e.getMessage());
        return;
      }
      jobs.markFilesDeleted(id);
      LOG.info("Deleted the files of job {}, it was not saved", id);
    }
  }
}
