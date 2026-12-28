package io.github.bberkayerciyes.usulbeat.messaging;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.NullNode;

/** Stores messages in the caller's transaction. {@link OutboxPublisher} sends them. */
@Component
public class Outbox {

  static final int BARS = 8;

  private final JdbcClient jdbc;
  private final JsonMapper json;

  Outbox(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void add(BeatRequest request) {
    add(request.jobId(), MessageTypes.REQUESTED, settings(request));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void add(RenderRequest request) {
    Map<String, Object> payload = settings(request.origin());
    payload.put("parentJobId", request.parentJobId().toString());
    payload.put("events", request.edit().events());
    payload.put("mix", request.edit().mix());
    add(request.origin().jobId(), MessageTypes.RENDER_REQUESTED, payload);
  }

  private void add(UUID jobId, String type, Map<String, Object> payload) {
    UUID messageId = UUID.randomUUID();
    jdbc.sql("INSERT INTO outbox (message_id, job_id, type, body) VALUES (?, ?, ?, ?)")
        .params(messageId, jobId, type, body(messageId, jobId, type, payload))
        .update();
  }

  private static Map<String, Object> settings(BeatRequest request) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("usulId", request.usulId());
    payload.put("bpm", request.bpm());
    payload.put("bars", BARS);
    payload.put("density", request.density());
    payload.put("variation", request.variation());
    payload.put("groove", request.groove());
    payload.put("seed", request.seed());
    payload.put("modelVersion", request.modelVersion());
    payload.put("kit", request.kit());
    // The mapper leaves out null, but the contract asks for it.
    payload.put(
        "mixPreset", request.mixPreset() == null ? NullNode.getInstance() : request.mixPreset());
    payload.put("drums", request.drums() == null ? NullNode.getInstance() : request.drums());
    return payload;
  }

  private String body(UUID messageId, UUID jobId, String type, Map<String, Object> payload) {
    Map<String, Object> message = new LinkedHashMap<>();
    message.put("messageId", messageId.toString());
    message.put("type", type);
    message.put("occurredAt", Instant.now().truncatedTo(ChronoUnit.MILLIS).toString());
    message.put("jobId", jobId.toString());
    message.put("payload", payload);
    return json.writeValueAsString(message);
  }
}
