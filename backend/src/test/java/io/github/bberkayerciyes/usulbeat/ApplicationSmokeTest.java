package io.github.bberkayerciyes.usulbeat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.time.Duration;
import org.junit.jupiter.api.Test;

class ApplicationSmokeTest extends BackendTest {

  @Test
  void healthReportsDatabaseAndBroker() {
    client
        .get()
        .uri("/actuator/health")
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo("UP")
        .jsonPath("$.components.db.status")
        .isEqualTo("UP")
        .jsonPath("$.components.rabbit.status")
        .isEqualTo("UP");
  }

  @Test
  void readinessDoesNotDependOnTheBroker() {
    client
        .get()
        .uri("/actuator/health/readiness")
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.components.db.status")
        .isEqualTo("UP")
        .jsonPath("$.components.rabbit")
        .doesNotExist();
  }

  @Test
  void openApiDescribesTheEndpoints() {
    client
        .get()
        .uri("/v3/api-docs")
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.paths['/api/v1/usuls'].get")
        .exists()
        .jsonPath("$.paths['/api/v1/jobs'].post.responses['202']")
        .exists()
        .jsonPath("$.paths['/api/v1/jobs/{id}/events'].get")
        .exists()
        .jsonPath("$.paths['/api/v1/jobs/{id}/artifacts/{type}'].get.responses['206']")
        .exists()
        .jsonPath("$.components.schemas.TempoInput.properties.unit.enum[0]")
        .isEqualTo("quarter")
        .jsonPath(
            "$.paths['/api/v1/jobs/{id}/artifacts/{type}'].get.parameters[?(@.name=='type')]"
                + ".schema.enum[0]")
        .isEqualTo("midi");
  }

  @Test
  void metricsCoverJobsQueueWaitAndOutbox() {
    createJob();
    await()
        .atMost(Duration.ofSeconds(15))
        .untilAsserted(() ->
            assertThat(prometheus())
                .contains("usul_jobs{state=\"QUEUED\"} 1.0")
                .contains("usul_outbox_backlog 0.0")
                .contains("usul_job_queue_wait_seconds_count")
                .contains("usul_job_processing_seconds_count"));
  }

  private String prometheus() {
    return client
        .get()
        .uri("/actuator/prometheus")
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody(String.class)
        .returnResult()
        .getResponseBody();
  }
}
