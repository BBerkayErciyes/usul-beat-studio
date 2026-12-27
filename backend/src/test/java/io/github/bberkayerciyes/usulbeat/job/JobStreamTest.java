package io.github.bberkayerciyes.usulbeat.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import io.github.bberkayerciyes.usulbeat.BackendTest;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;

class JobStreamTest extends BackendTest {

  @LocalServerPort private int port;
  @Autowired private JobStreams streams;

  private final HttpClient http = HttpClient.newHttpClient();

  @AfterEach
  void close() {
    http.shutdownNow();
  }

  @Test
  void streamShowsEveryStepAndClosesAfterTheLast() throws Exception {
    UUID id = createJob();
    var lines = readAll(id);
    await().until(() -> streams.openStreams() == 1);
    sendProgress(id, "GENERATING", 1);
    awaitState(id, "GENERATING");
    sendProgress(id, "RENDERING", 1);
    awaitState(id, "RENDERING");
    sendCompleted(UUID.randomUUID(), id, 1, 1);

    assertThat(states(lines.get(10, java.util.concurrent.TimeUnit.SECONDS)))
        .startsWith("QUEUED")
        .endsWith("COMPLETED")
        .containsSubsequence("GENERATING", "RENDERING", "COMPLETED")
        .doesNotHaveDuplicates();
    await().until(() -> streams.openStreams() == 0);
  }

  /** Changes the job while many streams connect. Each one must still see the final state. */
  @Test
  void noUpdateIsLostWhileConnecting() throws Exception {
    UUID id = createJob();
    var open = Stream.generate(() -> readAll(id)).limit(20).toList();
    sendProgress(id, "GENERATING", 1);
    sendProgress(id, "RENDERING", 1);
    sendFailed(id, "RENDERING_FAILED", "http://internal-host:1234 broke");
    var late = Stream.generate(() -> readAll(id)).limit(20).toList();
    for (var lines : Stream.concat(open.stream(), late.stream()).toList()) {
      List<String> received = lines.get(10, java.util.concurrent.TimeUnit.SECONDS);
      assertThat(states(received)).endsWith("FAILED").doesNotHaveDuplicates();
      assertThat(String.join("\n", received)).doesNotContain("internal-host");
    }
  }

  @Test
  void reconnectAfterTheFinalStateIsToldToStop() throws Exception {
    UUID id = createJob();
    sendFailed(id, "INTERNAL_ERROR", "x");
    awaitState(id, "FAILED");
    String version = job(id).get("version").asString();
    assertThat(status(id, version)).isEqualTo(204);
    assertThat(status(id, "1")).isEqualTo(200);
  }

  @Test
  void heartbeatsArriveAndFindDeadConnections() throws Exception {
    // Streams of other tests end a moment after their last event.
    await().until(() -> streams.openStreams() == 0);
    UUID id = createJob();
    HttpResponse<InputStream> response =
        http.send(request(id).build(), BodyHandlers.ofInputStream());
    assertThat(response.headers().firstValue("Content-Type").orElseThrow())
        .startsWith("text/event-stream");
    var text = new StringBuilder();
    byte[] buffer = new byte[4096];
    while (!text.toString().contains(":heartbeat")) {
      text.append(new String(buffer, 0, response.body().read(buffer)));
    }
    assertThat(streams.openStreams()).isEqualTo(1);
    response.body().close();
    http.shutdownNow();
    await().atMost(Duration.ofSeconds(5)).until(() -> streams.openStreams() == 0);
  }

  private HttpRequest.Builder request(UUID id) {
    return HttpRequest.newBuilder(
        URI.create("http://localhost:" + port + JOBS + "/" + id + "/events"));
  }

  private CompletableFuture<List<String>> readAll(UUID id) {
    return http.sendAsync(request(id).build(), BodyHandlers.ofLines())
        .thenApplyAsync(response -> response.body().toList());
  }

  private int status(UUID id, String lastEventId) throws Exception {
    return http.send(
            request(id).header("Last-Event-ID", lastEventId).build(), BodyHandlers.discarding())
        .statusCode();
  }

  private List<String> states(List<String> lines) {
    return lines.stream()
        .filter(line -> line.startsWith("data:"))
        .map(line -> json.readTree(line.substring(5)).get("state").asString())
        .toList();
  }
}
