package io.github.bberkayerciyes.usulbeat.library;

/** The folder of saved songs cannot be read or written. */
public class LibraryException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  LibraryException(String message, Throwable cause) {
    super(message, cause);
  }
}
