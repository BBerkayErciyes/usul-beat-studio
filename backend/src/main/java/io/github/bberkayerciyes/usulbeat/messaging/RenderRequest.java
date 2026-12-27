package io.github.bberkayerciyes.usulbeat.messaging;

import java.util.UUID;

/**
 * Content of beat.render.requested.v1. {@code origin} has the id of the new job, and the settings
 * of the generated beat that the edits started from.
 */
public record RenderRequest(BeatRequest origin, UUID parentJobId, BeatEdit edit) {}
