package io.github.bberkayerciyes.usulbeat.library;

import java.time.Instant;
import java.util.List;

/** The content of recipe.json. The id is the name of the folder and is not written into it. */
record SavedSong(int formatVersion, Instant savedAt, Recipe recipe, List<SavedFile> files) {

  /** The type is the one that the API uses for the files of a job: wav, loop, midi. */
  record SavedFile(String type, String name, String contentType, long sizeBytes, String sha256) {}
}
