package io.github.bberkayerciyes.usulbeat.messaging;

/** A message that no retry can fix. */
class InvalidMessageException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  InvalidMessageException(String message) {
    super(message);
  }
}
