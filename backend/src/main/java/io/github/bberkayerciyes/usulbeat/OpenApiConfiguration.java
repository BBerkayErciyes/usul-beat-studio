package io.github.bberkayerciyes.usulbeat;

import io.swagger.v3.core.converter.ModelConverters;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.media.Content;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.servers.Server;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Makes the API document exact enough to generate a client from it. */
@Configuration(proxyBeanMethods = false)
class OpenApiConfiguration {

  @Bean
  OpenAPI apiDescription() {
    return new OpenAPI()
        .info(new Info().title("usul-beat-studio").version("v1"))
        // Without it the document contains the address of this instance.
        .servers(List.of(new Server().url("/")));
  }

  @Bean
  OpenApiCustomizer exactResponses() {
    return api -> {
      api.getComponents().getSchemas().values().forEach(OpenApiConfiguration::requireFields);
      ModelConverters.getInstance(true)
          .readAll(Problem.class)
          .forEach(api.getComponents()::addSchemas);
      api.getPaths().values().stream()
          .flatMap(path -> path.readOperations().stream())
          .flatMap(operation -> operation.getResponses().entrySet().stream())
          .filter(response -> response.getKey().startsWith("4"))
          .forEach(response ->
              response
                  .getValue()
                  .content(
                      new Content()
                          .addMediaType(
                              "application/problem+json",
                              new MediaType().schema(new Schema<>().$ref("Problem")))));
    };
  }

  /**
   * Responses leave out null fields. So every field is required, except the ones marked with
   * {@code @Nullable}. Request types name their required fields themselves.
   */
  private static void requireFields(Schema<?> schema) {
    var fields = schema.getProperties();
    if (fields == null || schema.getRequired() != null) {
      return;
    }
    fields.forEach((name, field) -> {
      if (!removeNull(field)) {
        schema.addRequiredItem(name);
      }
    });
  }

  /** True if the schema allowed null, either as a type or as an alternative to a reference. */
  private static boolean removeNull(Schema<?> field) {
    if (field.getOneOf() != null) {
      Schema<?> reference = field.getOneOf().getFirst();
      field.oneOf(null).$ref(reference.get$ref());
      return true;
    }
    return field.getTypes() != null && field.getTypes().remove("null");
  }

  /** RFC 9457 problem details, as the exception handler writes them. */
  @SuppressWarnings("unused") // Only its shape is read.
  private record Problem(
      String type,
      String title,
      @NotNull Integer status,
      String detail,
      String instance,
      @NotNull String code,
      List<InvalidField> errors) {}

  @SuppressWarnings("unused")
  private record InvalidField(@NotNull String field, @NotNull String message) {}
}
