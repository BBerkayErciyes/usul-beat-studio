package io.github.bberkayerciyes.usulbeat;

import static org.assertj.core.api.Assertions.assertThat;

import com.networknt.schema.Error;
import com.networknt.schema.InputFormat;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SchemaRegistryConfig;
import com.networknt.schema.dialect.Dialects;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/** Runs the shared examples in contracts/ against the shared schemas. The worker does the same. */
class ContractExamplesTest {

  private static final Path CONTRACTS = Path.of("..", "contracts");
  private static final List<String> MESSAGES =
      List.of(
          "beat.job.requested.v1",
          "beat.job.requested.v2",
          "beat.job.requested.v3",
          "beat.job.requested.v4",
          "beat.job.requested.v5",
          "beat.job.progressed.v1",
          "beat.job.completed.v1",
          "beat.job.completed.v2",
          "beat.job.requested.v6",
          "beat.job.requested.v7",
          "beat.job.requested.v8",
          "beat.job.previewed.v1",
          "beat.job.completed.v3",
          "beat.stems.requested.v1",
          "beat.stems.requested.v2",
          "beat.stems.requested.v3",
          "beat.stems.finished.v1",
          "beat.job.failed.v1",
          "beat.render.requested.v1",
          "beat.render.requested.v2",
          "beat.render.requested.v3",
          "beat.render.requested.v4",
          "beat.stems.requested.v4");

  /** Not a message. The worker writes it and checks its files against the schema. */
  private static final List<String> FILES =
      List.of(
          "beat.file.v2",
          "beat.file.v3",
          "beat.file.v4",
          "beat.file.v5",
          "beat.file.v6",
          "beat.file.v7",
          "beat.file.v8",
          "beat.file.v9");

  // Draft 2020-12 does not check "format" unless this is enabled.
  private static final SchemaRegistry REGISTRY =
      SchemaRegistry.withDialect(
          Dialects.getDraft202012(),
          builder ->
              builder.schemaRegistryConfig(
                  SchemaRegistryConfig.builder().formatAssertionsEnabled(true).build()));

  @Test
  void everySchemaHasExamples() {
    assertThat(list(CONTRACTS.resolve("schemas")))
        .extracting(path -> path.getFileName().toString().replace(".schema.json", ""))
        .containsAll(FILES)
        .filteredOn(name -> !FILES.contains(name))
        .containsExactlyInAnyOrderElementsOf(MESSAGES);
    for (String message : MESSAGES) {
      assertThat(examples(message, "valid")).as("%s valid", message).isNotEmpty();
      assertThat(examples(message, "invalid")).as("%s invalid", message).isNotEmpty();
    }
  }

  @ParameterizedTest
  @MethodSource
  void validExampleIsAccepted(Path example) {
    assertThat(validate(example)).isEmpty();
  }

  @ParameterizedTest
  @MethodSource
  void invalidExampleIsRejectedForOneReason(Path example) {
    assertThat(validate(example)).hasSize(1);
  }

  static Stream<Path> validExampleIsAccepted() {
    return MESSAGES.stream().flatMap(message -> examples(message, "valid").stream());
  }

  static Stream<Path> invalidExampleIsRejectedForOneReason() {
    return MESSAGES.stream().flatMap(message -> examples(message, "invalid").stream());
  }

  private static List<Path> examples(String message, String kind) {
    return list(CONTRACTS.resolve("examples").resolve(message).resolve(kind));
  }

  private static List<Error> validate(Path example) {
    String message = example.getParent().getParent().getFileName().toString();
    String schema = read(CONTRACTS.resolve("schemas").resolve(message + ".schema.json"));
    return REGISTRY.getSchema(schema, InputFormat.JSON).validate(read(example), InputFormat.JSON);
  }

  private static List<Path> list(Path directory) {
    try (Stream<Path> paths = Files.list(directory)) {
      return paths.sorted().toList();
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  private static String read(Path path) {
    try {
      return Files.readString(path);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }
}
