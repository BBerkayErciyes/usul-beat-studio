package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.library.LibraryException;
import io.github.bberkayerciyes.usulbeat.storage.StorageException;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;
import org.springframework.web.util.DisconnectedClientHelper;
import tools.jackson.databind.DatabindException;
import tools.jackson.databind.exc.UnrecognizedPropertyException;

/** Every error as RFC 9457 problem details. Causes and stack traces go to the log only. */
@RestControllerAdvice
class ApiExceptionHandler extends ResponseEntityExceptionHandler {

  private static final Logger LOG = LoggerFactory.getLogger(ApiExceptionHandler.class);
  private static final int MAX_FIELD_ERRORS = 20;

  @Override
  protected ResponseEntity<Object> handleMethodArgumentNotValid(
      MethodArgumentNotValidException e,
      HttpHeaders headers,
      HttpStatusCode status,
      WebRequest request) {
    List<Map<String, String>> errors =
        e.getBindingResult().getFieldErrors().stream()
            // A long list of events can have the same mistake in each of them.
            .limit(MAX_FIELD_ERRORS)
            .map(error ->
                Map.of("field", error.getField(), "message", "" + error.getDefaultMessage()))
            .toList();
    ProblemDetail problem =
        ApiException.problem(
            HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "The request has invalid fields.");
    problem.setProperty("errors", errors);
    return problem(problem);
  }

  @Override
  protected ResponseEntity<Object> handleHttpMessageNotReadable(
      HttpMessageNotReadableException e,
      HttpHeaders headers,
      HttpStatusCode status,
      WebRequest request) {
    // The original message can name Java classes.
    String detail =
        switch (e.getCause()) {
          case UnrecognizedPropertyException unknown ->
              "Unknown field '%s'.".formatted(unknown.getPropertyName());
          case DatabindException wrong when !wrong.getPath().isEmpty() ->
              "Field '%s' has the wrong type or value.".formatted(path(wrong));
          case null, default -> "The body is missing or is not valid JSON.";
        };
    return problem(ApiException.problem(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", detail));
  }

  private static String path(DatabindException e) {
    return String.join(
        ".",
        e.getPath().stream()
            .map(part ->
                part.getPropertyName() == null
                    ? Integer.toString(part.getIndex())
                    : part.getPropertyName())
            .toList());
  }

  /** Gives the errors of Spring MVC a code too. */
  @Override
  protected ResponseEntity<Object> createResponseEntity(
      Object body, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
    if (body instanceof ProblemDetail problem
        && (problem.getProperties() == null || !problem.getProperties().containsKey("code"))) {
      HttpStatus known = HttpStatus.resolve(status.value());
      String code = known == null ? "ERROR" : known.name();
      problem.setProperty("code", code);
      problem.setType(ApiException.type(code));
    }
    return super.createResponseEntity(body, headers, status, request);
  }

  @ExceptionHandler
  ResponseEntity<Object> storageDown(StorageException e) {
    LOG.error("Storage failed", e);
    return unavailable("STORAGE_UNAVAILABLE", "The files cannot be read at the moment.");
  }

  @ExceptionHandler
  ResponseEntity<Object> libraryBroken(LibraryException e) {
    LOG.error("Library failed", e);
    return unavailable("LIBRARY_UNAVAILABLE", "The folder of saved songs cannot be used.");
  }

  @ExceptionHandler({
    DataAccessResourceFailureException.class,
    CannotCreateTransactionException.class
  })
  ResponseEntity<Object> databaseDown(Exception e) {
    LOG.error("Database not available: {}", e.getMessage());
    return unavailable("SERVICE_UNAVAILABLE", "The service is not available at the moment.");
  }

  @ExceptionHandler
  ResponseEntity<Object> unexpected(Exception e) {
    if (DisconnectedClientHelper.isClientDisconnectedException(e)) {
      LOG.debug("Client closed the connection");
      return null;
    }
    LOG.error("Unexpected error", e);
    return problem(
        ApiException.problem(
            HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "An unexpected error occurred."));
  }

  private static ResponseEntity<Object> unavailable(String code, String detail) {
    return problem(ApiException.problem(HttpStatus.SERVICE_UNAVAILABLE, code, detail));
  }

  private static ResponseEntity<Object> problem(ProblemDetail problem) {
    return ResponseEntity.status(problem.getStatus())
        .contentType(MediaType.APPLICATION_PROBLEM_JSON)
        .body(problem);
  }
}
