package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.Tempo;

/** Everything that makes a beat, except the seed, the model version and the sound. */
record JobParameters(String usulId, Tempo tempo, double density, double variation, double groove) {}
