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

  private final JdbcClient jdbc;
  private final JsonMapper json;

  Outbox(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void add(SongRequest request) {
    add(request, request.song() == null ? MessageTypes.REQUESTED : MessageTypes.RENDER_REQUESTED);
  }

  /** Asks for the stems of a song that exists. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void addStems(SongRequest request) {
    add(
        request,
        request.song() == null
            ? MessageTypes.STEMS_REQUESTED
            : MessageTypes.EDITED_STEMS_REQUESTED);
  }

  private void add(SongRequest request, String type) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("styleId", request.styleId());
    // The mapper leaves out null, but the contract asks for it.
    payload.put("bpm", request.bpm() == null ? NullNode.getInstance() : request.bpm());
    payload.put("key", request.key() == null ? NullNode.getInstance() : request.key());
    payload.put("length", request.length());
    payload.put("seed", request.seed());
    payload.put("modelVersion", request.modelVersion());
    payload.put("layers", request.layers());
    if (request.song() != null) {
      payload.put("song", request.song());
    }
    add(request.jobId(), type, payload);
  }

  private void add(UUID jobId, String type, Map<String, Object> payload) {
    UUID messageId = UUID.randomUUID();
    jdbc.sql("INSERT INTO outbox (message_id, job_id, type, body) VALUES (?, ?, ?, ?)")
        .params(messageId, jobId, type, body(messageId, jobId, type, payload))
        .update();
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
