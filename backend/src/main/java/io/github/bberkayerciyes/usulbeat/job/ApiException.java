package io.github.bberkayerciyes.usulbeat.job;

import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

/** An expected error. Its detail is written for the client. */
class ApiException extends ErrorResponseException {

  private static final long serialVersionUID = 1L;

  private ApiException(HttpStatus status, String code, String detail) {
    super(status, problem(status, code, detail), null);
  }

  static ProblemDetail problem(HttpStatus status, String code, String detail) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
    problem.setType(type(code));
    problem.setProperty("code", code);
    return problem;
  }

  static URI type(String code) {
    return URI.create("urn:usul-beat:problem:" + code.toLowerCase(java.util.Locale.ROOT));
  }

  static ApiException jobNotFound() {
    return new ApiException(HttpStatus.NOT_FOUND, "JOB_NOT_FOUND", "There is no job with this id.");
  }

  static ApiException invalid(String code, String detail) {
    return new ApiException(HttpStatus.BAD_REQUEST, code, detail);
  }

  static ApiException idempotencyKeyReused() {
    return new ApiException(
        HttpStatus.UNPROCESSABLE_CONTENT,
        "IDEMPOTENCY_KEY_REUSED",
        "This Idempotency-Key was used with a different request.");
  }

  static ApiException tooManyJobs(int limit) {
    var exception =
        new ApiException(
            HttpStatus.TOO_MANY_REQUESTS,
            "TOO_MANY_ACTIVE_JOBS",
            "There are already %d active jobs. Try again when one has finished.".formatted(limit));
    exception.getHeaders().set("Retry-After", "5");
    return exception;
  }

  static ApiException editNotFound() {
    return new ApiException(
        HttpStatus.NOT_FOUND, "EDIT_NOT_FOUND", "This beat was generated, not edited.");
  }

  static ApiException kitNotFound() {
    return new ApiException(HttpStatus.NOT_FOUND, "KIT_NOT_FOUND", "There is no kit with this id.");
  }

  static ApiException beatNotReady(JobState state) {
    return new ApiException(
        HttpStatus.CONFLICT,
        "BEAT_NOT_READY",
        "The beat is %s. Only COMPLETED beats can be edited.".formatted(state));
  }

  static ApiException modelVersionChanged(String version) {
    return new ApiException(
        HttpStatus.CONFLICT,
        "MODEL_VERSION_CHANGED",
        "The beat was made by %s, which is not in use any more. An edit would change its sound."
            .formatted(version));
  }

  static ApiException artifactNotReady(JobState state) {
    return new ApiException(
        HttpStatus.CONFLICT,
        "ARTIFACT_NOT_READY",
        "The job is %s. Artifacts exist only for COMPLETED jobs.".formatted(state));
  }

  static ApiException rangeNotSatisfiable(long size) {
    var exception =
        new ApiException(
            HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
            "RANGE_NOT_SATISFIABLE",
            "The file has %d bytes.".formatted(size));
    exception.getHeaders().set("Content-Range", "bytes */" + size);
    return exception;
  }
}
