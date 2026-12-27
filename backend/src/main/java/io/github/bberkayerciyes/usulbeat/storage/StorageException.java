package io.github.bberkayerciyes.usulbeat.storage;

/** The artifact could not be read. The message is for logs, not for clients. */
public class StorageException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  StorageException(String message, Throwable cause) {
    super(message, cause);
  }
}
