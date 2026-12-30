package io.github.bberkayerciyes.usulbeat.messaging;

/** Message types. Each one is also the routing key and the name of a schema in contracts/. */
final class MessageTypes {

  static final String REQUESTED = "beat.job.requested.v8";
  static final String STEMS_REQUESTED = "beat.stems.requested.v3";
  // The same two for a song with edited notes.
  static final String RENDER_REQUESTED = "beat.render.requested.v4";
  static final String EDITED_STEMS_REQUESTED = "beat.stems.requested.v4";

  static final String PROGRESSED = "beat.job.progressed.v1";
  static final String PREVIEWED = "beat.job.previewed.v1";
  static final String COMPLETED = "beat.job.completed.v3";
  static final String FAILED = "beat.job.failed.v1";
  static final String STEMS_FINISHED = "beat.stems.finished.v1";

  private MessageTypes() {}
}
