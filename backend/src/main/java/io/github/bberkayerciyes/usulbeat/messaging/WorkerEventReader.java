package io.github.bberkayerciyes.usulbeat.messaging;

import com.networknt.schema.InputFormat;
import com.networknt.schema.Schema;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SchemaRegistryConfig;
import com.networknt.schema.dialect.Dialects;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Checks a worker event against its schema in contracts/ and turns it into an object. */
@Component
class WorkerEventReader {

  record Received(UUID messageId, String type, WorkerEvent event) {}

  private final JsonMapper json;
  private final Map<String, Schema> schemas = new HashMap<>();

  WorkerEventReader(JsonMapper json) throws IOException {
    this.json = json;
    var registry =
        SchemaRegistry.withDialect(
            Dialects.getDraft202012(),
            builder ->
                builder.schemaRegistryConfig(
                    // Draft 2020-12 does not check "format" unless this is enabled.
                    SchemaRegistryConfig.builder().formatAssertionsEnabled(true).build()));
    for (String type :
        List.of(
            MessageTypes.PROGRESSED,
            MessageTypes.PREVIEWED,
            MessageTypes.COMPLETED,
            MessageTypes.FAILED,
            MessageTypes.STEMS_FINISHED)) {
      try (InputStream file =
          new ClassPathResource("contracts/" + type + ".schema.json").getInputStream()) {
        schemas.put(type, registry.getSchema(file, InputFormat.JSON));
      }
    }
  }

  Received read(byte[] body) {
    JsonNode message;
    try {
      message = json.readTree(body);
    } catch (JacksonException e) {
      throw new InvalidMessageException("not JSON");
    }
    String type = message.path("type").asString("");
    Schema schema = schemas.get(type);
    if (schema == null) {
      throw new InvalidMessageException("unknown type");
    }
    var errors = schema.validate(message);
    if (!errors.isEmpty()) {
      throw new InvalidMessageException(type + ": " + errors);
    }
    UUID jobId = UUID.fromString(message.get("jobId").asString());
    return new Received(
        UUID.fromString(message.get("messageId").asString()),
        type,
        event(type, jobId, message.get("payload")));
  }

  private static WorkerEvent event(String type, UUID jobId, JsonNode payload) {
    return switch (type) {
      case MessageTypes.PROGRESSED ->
          new WorkerEvent.Progressed(
              jobId, payload.get("state").asString(), payload.get("attempt").asInt());
      case MessageTypes.PREVIEWED ->
          new WorkerEvent.Previewed(
              jobId,
              payload.get("bpm").asInt(),
              payload.get("key").asString(),
              file(jobId, payload.get("loop")));
      case MessageTypes.STEMS_FINISHED ->
          new WorkerEvent.StemsFinished(jobId, fileOrNull(jobId, payload.get("stems")));
      case MessageTypes.COMPLETED -> {
        JsonNode files = payload.get("artifacts");
        yield new WorkerEvent.Completed(
            jobId,
            payload.get("bpm").asInt(),
            payload.get("key").asString(),
            file(jobId, files.get("midi")),
            file(jobId, files.get("wav")),
            fileOrNull(jobId, files.get("loop")));
      }
      default ->
          new WorkerEvent.Failed(
              jobId, payload.get("errorCode").asString(), payload.get("message").asString());
    };
  }

  private static WorkerEvent.StoredFile fileOrNull(UUID jobId, JsonNode artifact) {
    return artifact.isNull() ? null : file(jobId, artifact);
  }

  private static WorkerEvent.StoredFile file(UUID jobId, JsonNode artifact) {
    // The schema cannot compare two fields.
    if (!artifact.get("key").asString().startsWith("jobs/" + jobId + "/")) {
      throw new InvalidMessageException("the artifact key belongs to another job");
    }
    return new WorkerEvent.StoredFile(
        artifact.get("sizeBytes").asLong(), artifact.get("sha256").asString());
  }
}
