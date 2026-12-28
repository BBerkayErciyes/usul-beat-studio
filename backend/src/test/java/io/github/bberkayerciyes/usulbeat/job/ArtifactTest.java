package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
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
import tools.jackson.databind.JsonNode;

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
    for (String name : new String[] {"beat.mid", "beat.wav", "beat.json"}) {
      s3.putObject(
          request -> request.bucket("usul-artifacts").key("jobs/" + id + "/" + name),
          RequestBody.fromString(CONTENT));
    }
    sendCompleted(UUID.randomUUID(), id, 10, 10);
    awaitState(id, "COMPLETED");
  }

  @ParameterizedTest
  @CsvSource({"midi,audio/midi,mid", "wav,audio/wav,wav", "metadata,application/json,json"})
  void downloadHasTypeNameAndLength(String type, String contentType, String extension) {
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
            "attachment; filename=\"roman-9-8-2223-110-quarter-seed7." + extension + "\"")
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
    assertThat(artifacts.size()).isEqualTo(3);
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
  void kitIsServedForeverAndOnlyIfItExists() {
    String kit = "cd".repeat(32);
    s3.putObject(
        request -> request.bucket("usul-artifacts").key("kits/" + kit + "/kit.wav"),
        RequestBody.fromString(CONTENT));
    client
        .get()
        .uri("/api/v1/kits/" + kit + "/kit.wav")
        .exchange()
        .expectStatus()
        .isOk()
        .expectHeader()
        .valueEquals("Content-Type", "audio/wav")
        .expectHeader()
        .valueEquals("Cache-Control", "max-age=31536000, public, immutable")
        .expectBody(String.class)
        .isEqualTo(CONTENT);
    for (String missing : List.of(kit + "/kit.json", "ef".repeat(32) + "/kit.wav", "x/kit.wav")) {
      client
          .get()
          .uri("/api/v1/kits/" + missing)
          .exchange()
          .expectStatus()
          .isNotFound()
          .expectBody()
          .jsonPath("$.code")
          .isEqualTo("KIT_NOT_FOUND");
    }
  }

  @Test
  void kitsAreListedWithTheChecksumsOfTheWorker() {
    s3.deleteObject(request -> request.bucket("usul-artifacts").key("kits/index.json"));
    JsonNode list = kits();
    assertThat(list.get("defaultKit").asString()).isEqualTo("darbuka-deep");
    assertThat(list.get("defaultPreset").get("id").asString()).isEqualTo("trap-v3-1");
    assertThat(list.get("defaultPreset").get("darbukaSemitones").asDouble()).isEqualTo(-2);
    JsonNode tek = list.get("defaultPreset").get("strokes").get(0);
    assertThat(tek.get("stroke").asString()).isEqualTo("tek");
    assertThat(tek.get("gainDb").asDouble()).isEqualTo(-1.9);
    assertThat(tek.get("shelf").get("hz").asDouble()).isEqualTo(1100);
    assertThat(list.get("kits").size()).isEqualTo(4);
    assertThat(list.get("kits").get(1).has("sha256")).isFalse();

    putIndex("{\"kits\": {\"darbuka-deep\": \"" + "a".repeat(64) + "\"}}");
    JsonNode deep = kits().get("kits").get(1);
    assertThat(deep.get("id").asString()).isEqualTo("darbuka-deep");
    assertThat(deep.get("offered").asBoolean()).isTrue();
    assertThat(deep.get("sha256").asString()).isEqualTo("a".repeat(64));

    putIndex("not json");
    assertThat(kits().get("kits").get(1).has("sha256")).isFalse();
  }

  private JsonNode kits() {
    var response = client.get().uri("/api/v1/kits").exchange().expectStatus().isOk();
    return json.readTree(response.expectBody().returnResult().getResponseBody());
  }

  private void putIndex(String content) {
    s3.putObject(
        request -> request.bucket("usul-artifacts").key("kits/index.json"),
        RequestBody.fromString(content));
  }

  private String url(String type) {
    return JOBS + "/" + id + "/artifacts/" + type;
  }

  private ResponseSpec get(String type, String range) {
    var request = client.get().uri(url(type));
    return (range == null ? request : request.header("Range", range)).exchange();
  }
}
