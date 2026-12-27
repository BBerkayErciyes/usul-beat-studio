package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

class WatchdogTest extends BackendTest {

  @Autowired private JobEvents events;

  @Test
  void failsOnlyJobsThatAreStuck() {
    UUID queued = createJob();
    UUID running = createJob();
    UUID fresh = createJob();
    sendProgress(running, "GENERATING", 1);
    sendProgress(fresh, "GENERATING", 1);
    awaitState(running, "GENERATING");
    awaitState(fresh, "GENERATING");

    // Older than the limit for a running job (10 minutes), but not for a queued one (30 minutes).
    age(queued, 11);
    age(running, 11);
    events.failStuckJobs();
    assertThat(job(queued).get("state").asString()).isEqualTo("QUEUED");
    assertThat(job(fresh).get("state").asString()).isEqualTo("GENERATING");
    assertThat(job(running).get("error").get("code").asString()).isEqualTo("TIMED_OUT");

    age(queued, 31);
    events.failStuckJobs();
    assertThat(job(queued).get("error").get("code").asString()).isEqualTo("TIMED_OUT");

    sendCompleted(UUID.randomUUID(), running, 1, 1);
    sendProgress(fresh, "RENDERING", 1);
    awaitState(fresh, "RENDERING");
    assertThat(job(running).get("state").asString()).as("late result").isEqualTo("FAILED");
  }

  private void age(UUID id, int minutes) {
    jdbc.sql("UPDATE job SET updated_at = now() - make_interval(mins => ?) WHERE id = ?")
        .params(minutes, id)
        .update();
  }
}
