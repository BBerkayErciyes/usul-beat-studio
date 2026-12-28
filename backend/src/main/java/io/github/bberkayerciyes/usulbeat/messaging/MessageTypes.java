package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.List;

/** Message types. Each one is also the routing key and the name of a schema in contracts/. */
final class MessageTypes {

  static final String REQUESTED = "beat.job.requested.v4";
  static final String RENDER_REQUESTED = "beat.render.requested.v3";

  /** No longer written, but the outbox can still have some from before an update. */
  static final List<String> REQUESTS_BEFORE =
      List.of(
          "beat.job.requested.v3",
          "beat.job.requested.v2",
          "beat.render.requested.v2",
          "beat.render.requested.v1");

  static final String PROGRESSED = "beat.job.progressed.v1";
  static final String COMPLETED = "beat.job.completed.v1";
  static final String FAILED = "beat.job.failed.v1";

  private MessageTypes() {}
}
