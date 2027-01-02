package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.client.RestTestClient.ResponseSpec;
import org.springframework.test.web.servlet.client.StatusAssertions;
import org.springframework.util.FileSystemUtils;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.BucketAlreadyOwnedByYouException;
import tools.jackson.databind.JsonNode;

/** Previews, stems on request, and what happens to the files of saved and unsaved songs. */
class SavedSongTest extends BackendTest {

  private static final String BUCKET = "usul-artifacts";
  private static final String SAVED = "/api/v1/saved-songs";
  private static final Path FOLDER = Path.of("target/saved-songs");

  @Value("${usul.storage.endpoint}")
  private URI endpoint;

  private S3Client s3;

  @BeforeEach
  void prepare() throws IOException {
    FileSystemUtils.deleteRecursively(FOLDER);
    s3 =
        S3Client.builder()
            .endpointOverride(endpoint)
            .forcePathStyle(true)
            .region(Region.US_EAST_1)
            .credentialsProvider(
                StaticCredentialsProvider.create(AwsBasicCredentials.create("test", "test-secret")))
            .build();
    try {
      s3.createBucket(request -> request.bucket(BUCKET));
    } catch (BucketAlreadyOwnedByYouException e) {
      // Another test created it.
    }
  }

  @Test
  void theLoopCanBeHeardWhileTheSongIsRendered() {
    UUID id = createJob();
    store(id, "loop.wav");
    sendProgress(id, "RENDERING", 1);
    awaitState(id, "RENDERING");
    send(
        "beat.job.previewed.v1",
        UUID.randomUUID(),
        id,
        Map.of("bpm", 144, "key", "F", "loop", file(id, "loop.wav", "audio/wav")));
    await().until(() -> job(id).get("artifacts").size() == 1);
    assertThat(job(id).get("state").asString()).isEqualTo("RENDERING");
    get(JOBS + "/" + id + "/artifacts/loop").expectStatus().isOk();
    get(JOBS + "/" + id + "/artifacts/wav").expectStatus().isEqualTo(409);
  }

  @Test
  void anUnsavedSongGoesWhenTheNextOneIsReady() {
    UUID first = completedSong();
    UUID next = createJob();
    get(JOBS + "/" + first + "/artifacts/wav").expectStatus().isOk();
    complete(next);

    await().until(() -> !exists(first, "beat.wav") && !exists(first, "beat.json"));
    JsonNode job = job(first);
    assertThat(job.get("filesDeleted").asBoolean()).isTrue();
    assertThat(job.get("artifacts").isEmpty()).isTrue();
    assertThat(job.get("seed").asLong()).as("the recipe stays").isEqualTo(7);
    get(JOBS + "/" + first + "/artifacts/wav").expectStatus().isEqualTo(410);
    post(first, "save").expectStatus().isEqualTo(410);
    assertThat(exists(next, "beat.wav")).isTrue();
  }

  @Test
  void songsFromBeforeTheSaveButtonKeepTheirFiles() {
    UUID old = completedSong();
    jdbc.sql("UPDATE job SET files_state = 'KEPT'").update();
    completedSong();
    completedSong();
    assertThat(job(old).get("filesDeleted").asBoolean()).isFalse();
    assertThat(exists(old, "beat.wav")).isTrue();
  }

  @Test
  void aSavedSongIsListedPlayedAndDeleted() throws IOException {
    UUID id = completedSong();
    post(id, "save").expectStatus().isNoContent();
    post(id, "save").expectStatus().isNoContent();
    completedSong();
    await().until(() -> !exists(id, "beat.wav"));

    JsonNode list = saved();
    assertThat(list.size()).isEqualTo(1);
    JsonNode song = list.get(0);
    assertThat(song.get("jobId").asString()).isEqualTo(id.toString());
    assertThat(song.get("seed").asLong()).isEqualTo(7);
    assertThat(song.get("files").size()).isEqualTo(3);
    Path folder = FOLDER.resolve(song.get("id").asString());
    assertThat(folder).isDirectoryContaining(file -> file.endsWith("recipe.json"));
    String wav = song.get("files").get(0).get("url").asString();
    get(wav).expectStatus().isOk().expectBody(String.class).isEqualTo(content(id, "beat.wav"));
    client
        .get()
        .uri(wav)
        .header("Range", "bytes=0-3")
        .exchange()
        .expectStatus()
        .isEqualTo(206)
        .expectBody(String.class)
        .isEqualTo(content(id, "beat.wav").substring(0, 4));

    // What somebody else put there stays.
    Files.writeString(folder.resolve("notes.txt"), "mine");
    delete(song).expectStatus().isNoContent();
    delete(song).expectStatus().isNotFound();
    assertThat(saved().isEmpty()).isTrue();
    assertThat(folder.toFile().list()).containsExactly("notes.txt");
  }

  @Test
  void wordsBelongToASavedSong() {
    post(completedSong(), "save").expectStatus().isNoContent();
    JsonNode song = saved().get(0);
    assertThat(song.has("lyrics")).isFalse();
    String id = song.get("id").asString();
    var part = Map.of("title", "Hook, 0:07", "text", "bu gece", "scheme", "AABB");
    putLyrics(id, Map.of("flow", "normal", "parts", Map.of("1", part))).isEqualTo(204);
    assertThat(saved().get(0).get("lyrics").get("parts").get("1").get("text").asString())
        .isEqualTo("bu gece");

    putLyrics(id, Map.of("flow", "loud", "parts", Map.of())).isEqualTo(400);
    putLyrics(id, Map.of("flow", "calm", "parts", Map.of("1", Map.of("text", "a")))).isEqualTo(400);
    putLyrics("nothing", Map.of("flow", "calm", "parts", Map.of())).isEqualTo(404);
    putLyrics(id, Map.of("flow", "calm", "parts", Map.of())).isEqualTo(204);
    assertThat(saved().get(0).has("lyrics")).isFalse();
  }

  @Test
  void aDamagedFileIsNotSaved() {
    UUID id = completedSong();
    s3.putObject(
        request -> request.bucket(BUCKET).key(key(id, "beat.mid")),
        RequestBody.fromString(content(id, "beat.mid").replace('b', 'x')));
    post(id, "save").expectStatus().isEqualTo(503);
    assertThat(saved().isEmpty()).isTrue();
    assertThat(FOLDER.toFile().list()).isEmpty();
  }

  @Test
  void foldersThatAreNotSongsAreLeftAlone() throws IOException {
    Files.createDirectories(FOLDER.resolve("my-mixes"));
    Files.createDirectories(FOLDER.resolve("broken"));
    Files.writeString(FOLDER.resolve("broken/recipe.json"), "{");
    assertThat(saved().isEmpty()).isTrue();
    client.delete().uri(SAVED + "/my-mixes").exchange().expectStatus().isNotFound();
    assertThat(FOLDER.resolve("my-mixes")).isDirectory();
    client.delete().uri(SAVED + "/..").exchange().expectStatus().is4xxClientError();
  }

  @Test
  void aRecipeCannotLeadOutOfItsFolder() throws IOException {
    UUID id = completedSong();
    post(id, "save").expectStatus().isNoContent();
    Path outside = Files.writeString(FOLDER.resolve("outside.txt"), "secret");
    JsonNode song = saved().get(0);
    Path recipe = FOLDER.resolve(song.get("id").asString()).resolve("recipe.json");
    Files.writeString(recipe, Files.readString(recipe).replace("song.wav", "../outside.txt"));
    get(song.get("files").get(0).get("url").asString()).expectStatus().isNotFound();
    delete(song).expectStatus().isNoContent();
    assertThat(outside).exists();
  }

  @Test
  void stemsAreMadeWhenSomebodyAsks() {
    UUID id = completedSong();
    receiveRequest();
    assertThat(job(id).has("stems")).isFalse();
    post(id, "stems").expectStatus().isAccepted();
    post(id, "stems").expectStatus().isAccepted();
    JsonNode message = json.readTree(receiveRequest().getBody());
    assertThat(message.get("type").asString()).isEqualTo("beat.stems.requested.v3");
    assertThat(message.get("payload").get("bpm").asInt()).isEqualTo(144);
    assertThat(rabbit.receive(REQUESTS, 300)).as("asked once").isNull();
    assertThat(job(id).get("stems").asString()).isEqualTo("MAKING");

    sendStems(id, null);
    await().until(() -> job(id).get("stems").asString().equals("FAILED"));
    post(id, "stems").expectStatus().isAccepted();
    sendStems(id, file(id, "stems.zip", "application/zip"));
    await().until(() -> job(id).get("stems").asString().equals("READY"));
    assertThat(job(id).get("artifacts").size()).isEqualTo(5);
    assertThat(job(id).get("state").asString()).isEqualTo("COMPLETED");
  }

  @Test
  void onlyACompletedSongCanBeSavedOrTakenApart() {
    UUID open = createJob();
    post(open, "save").expectStatus().isEqualTo(409);
    post(open, "stems").expectStatus().isEqualTo(409);
    post(UUID.randomUUID(), "save").expectStatus().isNotFound();
    UUID old = completedSong();
    jdbc.sql("UPDATE job SET model_version = 'song-v1'").update();
    post(old, "stems").expectStatus().isEqualTo(409);
  }

  private void sendStems(UUID id, Map<String, Object> file) {
    Map<String, Object> payload = new HashMap<>();
    payload.put("stems", file);
    payload.put("errorCode", file == null ? "RENDERING_FAILED" : null);
    send("beat.stems.finished.v1", UUID.randomUUID(), id, payload);
  }

  private UUID completedSong() {
    UUID id = createJob();
    complete(id);
    return id;
  }

  private void complete(UUID id) {
    Map<String, Object> artifacts = new HashMap<>();
    artifacts.put("midi", file(id, "beat.mid", "audio/midi"));
    artifacts.put("wav", file(id, "beat.wav", "audio/wav"));
    artifacts.put("loop", file(id, "loop.wav", "audio/wav"));
    for (String name : new String[] {"beat.mid", "beat.wav", "loop.wav", "beat.json"}) {
      store(id, name);
    }
    send(
        "beat.job.completed.v3",
        UUID.randomUUID(),
        id,
        Map.of(
            "seed", 7, "modelVersion", "song-v3", "bpm", 144, "key", "F", "artifacts", artifacts));
    awaitState(id, "COMPLETED");
  }

  private void store(UUID id, String name) {
    s3.putObject(
        request -> request.bucket(BUCKET).key(key(id, name)),
        RequestBody.fromString(content(id, name)));
  }

  private boolean exists(UUID id, String name) {
    return !s3.listObjectsV2(request -> request.bucket(BUCKET).prefix(key(id, name)))
        .contents()
        .isEmpty();
  }

  private static String key(UUID id, String name) {
    return "jobs/" + id + "/" + name;
  }

  private static String content(UUID id, String name) {
    return name + " of " + id;
  }

  private static Map<String, Object> file(UUID id, String name, String type) {
    byte[] content = content(id, name).getBytes(StandardCharsets.UTF_8);
    var file = new HashMap<>(artifact(id, name, type, content.length));
    try {
      file.put(
          "sha256", HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content)));
    } catch (java.security.NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
    return file;
  }

  private JsonNode saved() {
    return json.readTree(get(SAVED).expectBody().returnResult().getResponseBody());
  }

  private StatusAssertions putLyrics(String id, Map<String, Object> lyrics) {
    return client
        .put()
        .uri(SAVED + "/" + id + "/lyrics")
        .contentType(MediaType.APPLICATION_JSON)
        .body(lyrics)
        .exchange()
        .expectStatus();
  }

  private ResponseSpec get(String url) {
    return client.get().uri(url).exchange();
  }

  private ResponseSpec post(UUID id, String action) {
    return client.post().uri(JOBS + "/" + id + "/" + action).exchange();
  }

  private ResponseSpec delete(JsonNode song) {
    return client.delete().uri(SAVED + "/" + song.get("id").asString()).exchange();
  }
}
