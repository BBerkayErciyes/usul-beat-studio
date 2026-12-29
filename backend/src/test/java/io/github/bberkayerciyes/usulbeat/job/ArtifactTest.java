package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.test.web.servlet.client.RestTestClient.ResponseSpec;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.BucketAlreadyOwnedByYouException;

class ArtifactTest extends BackendTest {

  private static final String CONTENT = "0123456789";

  @Value("${usul.storage.endpoint}")
  private URI endpoint;

  private S3Client s3;
  private UUID id;

  @BeforeEach
  void completeAJob() {
    s3 =
        S3Client.builder()
            .endpointOverride(endpoint)
            .forcePathStyle(true)
            .region(Region.US_EAST_1)
            .credentialsProvider(
                StaticCredentialsProvider.create(AwsBasicCredentials.create("test", "test-secret")))
            .build();
    try {
      s3.createBucket(request -> request.bucket("usul-artifacts"));
    } catch (BucketAlreadyOwnedByYouException e) {
      // Another test created it.
    }
    id = createJob();
    for (String name : new String[] {"beat.mid", "beat.wav", "stems.zip", "beat.json"}) {
      s3.putObject(
          request -> request.bucket("usul-artifacts").key("jobs/" + id + "/" + name),
          RequestBody.fromString(CONTENT));
    }
    sendCompleted(UUID.randomUUID(), id, 10, 10);
    awaitState(id, "COMPLETED");
  }

  @ParameterizedTest
  @CsvSource({
    "midi,audio/midi,.mid",
    "wav,audio/wav,.wav",
    "stems,application/zip,-stems.zip",
    "metadata,application/json,.json"
  })
  void downloadHasTypeNameAndLength(String type, String contentType, String ending) {
    get(type, null)
        .expectStatus()
        .isOk()
        .expectHeader()
        .valueEquals("Content-Type", contentType)
        .expectHeader()
        .valueEquals("Content-Length", "10")
        .expectHeader()
        .valueEquals("Accept-Ranges", "bytes")
        .expectHeader()
        .valueEquals(
            "Content-Disposition",
            "attachment; filename=\"dark-atmos-draft-144bpm-F-seed7-2min" + ending + "\"")
        .expectBody(String.class)
        .isEqualTo(CONTENT);
  }

  @ParameterizedTest
  @CsvSource({
    "bytes=0-3,0123,bytes 0-3/10",
    "bytes=4-,456789,bytes 4-9/10",
    "bytes=-2,89,bytes 8-9/10",
    "bytes=8-99,89,bytes 8-9/10"
  })
  void rangeReturnsThePart(String range, String expected, String contentRange) {
    get("wav", range)
        .expectStatus()
        .isEqualTo(206)
        .expectHeader()
        .valueEquals("Content-Range", contentRange)
        .expectBody(String.class)
        .isEqualTo(expected);
  }

  @Test
  void rangeOutsideTheFileIsRefused() {
    get("wav", "bytes=10-")
        .expectStatus()
        .isEqualTo(416)
        .expectHeader()
        .valueEquals("Content-Range", "bytes */10");
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      value = {"bytes=0-1,4-5", "lines=1-2", "bytes=x"})
  void unsupportedRangeGivesTheWholeFile(String range) {
    get("wav", range).expectStatus().isOk().expectBody(String.class).isEqualTo(CONTENT);
  }

  @Test
  void ifRangeNeedsTheSameFile() {
    String etag = get("wav", null).returnResult(String.class).getResponseHeaders().getFirst("ETag");
    assertThat(etag).isNotBlank();
    for (var expected : java.util.Map.of(etag, 206, "\"other\"", 200).entrySet()) {
      client
          .get()
          .uri(url("wav"))
          .header("Range", "bytes=0-1")
          .header("If-Range", expected.getKey())
          .exchange()
          .expectStatus()
          .isEqualTo(expected.getValue());
    }
  }

  @Test
  void headHasNoBody() {
    client
        .method(HttpMethod.HEAD)
        .uri(url("wav"))
        .exchange()
        .expectStatus()
        .isOk()
        .expectHeader()
        .valueEquals("Content-Length", "10")
        .expectBody()
        .isEmpty();
  }

  @Test
  void jobShowsItsArtifacts() {
    var artifacts = job(id).get("artifacts");
    assertThat(artifacts.size()).isEqualTo(4);
    assertThat(artifacts.get(0).get("url").asString()).isEqualTo(url("midi"));
    assertThat(artifacts.get(0).get("sha256").asString()).isEqualTo(SHA);
  }

  @Test
  void openJobHasNoArtifactsYet() {
    UUID open = createJob();
    client
        .get()
        .uri(JOBS + "/" + open + "/artifacts/midi")
        .exchange()
        .expectStatus()
        .isEqualTo(409);
    client.get().uri(JOBS + "/" + id + "/artifacts/mp3").exchange().expectStatus().isBadRequest();
  }

  @Test
  void storageErrorsDoNotShowInternals() {
    s3.deleteObject(request -> request.bucket("usul-artifacts").key("jobs/" + id + "/beat.wav"));
    byte[] body =
        get("wav", null)
            .expectStatus()
            .isEqualTo(503)
            .expectBody()
            .returnResult()
            .getResponseBody();
    assertThat(new String(body, StandardCharsets.UTF_8))
        .contains("STORAGE_UNAVAILABLE")
        .doesNotContain("localhost", "usul-artifacts", "Exception", "jobs/" + id + "/beat");
  }

  @Test
  void aSongHasNoSeparateLoopUnlessTheWorkerStoredOne() {
    get("loop", null)
        .expectStatus()
        .isNotFound()
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("ARTIFACT_NOT_FOUND");

    UUID song = createJob();
    s3.putObject(
        request -> request.bucket("usul-artifacts").key("jobs/" + song + "/loop.wav"),
        RequestBody.fromString(CONTENT));
    sendCompleted(UUID.randomUUID(), song, 10, 10, 10L);
    awaitState(song, "COMPLETED");
    client
        .get()
        .uri(JOBS + "/" + song + "/artifacts/loop")
        .exchange()
        .expectStatus()
        .isOk()
        .expectHeader()
        .valueEquals(
            "Content-Disposition",
            "attachment; filename=\"dark-atmos-draft-144bpm-F-seed7-2min-loop.wav\"")
        .expectBody(String.class)
        .isEqualTo(CONTENT);
  }

  /** Rows of the earlier usul studio stay as they are after the migration. */
  @Test
  void beatOfTheUsulStudioIsStillListedAndDownloadable() {
    UUID old = UUID.randomUUID();
    jdbc.sql(
            """
            INSERT INTO job (id, state, attempt, version, usul_id, tempo_bpm, tempo_unit, density,
              variation, groove, kit, seed, model_version, request_hash, created_at, updated_at,
              finished_at, midi_size, midi_sha256, wav_size, wav_sha256)
            VALUES (?, 'COMPLETED', 1, 3, 'roman-9-8-2223', 110, 'QUARTER', 0.5, 0.4, 0.5,
              'darbuka-deep', 7, 'rule-v1', 'x', now(), now(), now(), 10, ?, 10, ?)
            """)
        .params(old, SHA, SHA)
        .update();
    s3.putObject(
        request -> request.bucket("usul-artifacts").key("jobs/" + old + "/beat.wav"),
        RequestBody.fromString(CONTENT));

    var job = job(old);
    assertThat(job.get("usulId").asString()).isEqualTo("roman-9-8-2223");
    assertThat(job.has("styleId")).isFalse();
    assertThat(job.get("artifacts").size()).isEqualTo(3);
    client
        .get()
        .uri(JOBS + "/" + old + "/artifacts/wav")
        .exchange()
        .expectStatus()
        .isOk()
        .expectHeader()
        .valueEquals(
            "Content-Disposition", "attachment; filename=\"roman-9-8-2223-110-quarter-seed7.wav\"");
    client.get().uri(JOBS + "/" + old + "/artifacts/stems").exchange().expectStatus().isNotFound();
  }

  private String url(String type) {
    return JOBS + "/" + id + "/artifacts/" + type;
  }

  private ResponseSpec get(String type, String range) {
    var request = client.get().uri(url(type));
    return (range == null ? request : request.header("Range", range)).exchange();
  }
}
