package io.github.bberkayerciyes.usulbeat.job;

/**
 * What happens to the files of a job in the storage. Copies in the library are not part of this.
 */
enum FilesState {
  /** From before songs could be saved. Never deleted. */
  KEPT,
  /** Deleted when the next song is ready. */
  TEMPORARY,
  /** To be deleted, and no longer shown. */
  EXPIRED,
  DELETED;

  boolean available() {
    return this == KEPT || this == TEMPORARY;
  }
}
