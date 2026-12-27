package io.github.bberkayerciyes.usulbeat;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.SerializationFeature;

/** The web client is generated from the file in contracts/, so it must describe this backend. */
class OpenApiDocumentTest extends BackendTest {

  private static final Path DOCUMENT = Path.of("../contracts/openapi/backend.v1.json");
  private static final Path CURRENT = Path.of("target/openapi/backend.v1.json");

  @Test
  void documentInContractsIsCurrent() throws IOException {
    byte[] body =
        client.get().uri("/v3/api-docs").exchange().expectBody().returnResult().getResponseBody();
    JsonNode current = json.readTree(body);
    Files.createDirectories(CURRENT.getParent());
    Files.writeString(
        CURRENT,
        json.writer()
                .with(SerializationFeature.INDENT_OUTPUT)
                .writeValueAsString(current)
                .replace("\r\n", "\n")
            + "\n");

    assertThat(DOCUMENT)
        .as("copy backend/%s to contracts/openapi and run npm run api in web", CURRENT)
        .exists();
    assertThat(json.readTree(Files.readAllBytes(DOCUMENT))).isEqualTo(current);
  }
}
