package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.Tempo;

/** Everything that makes a beat, except the seed and the model version. */
record JobParameters(String usulId, Tempo tempo, double density, double variation, double groove) {}
