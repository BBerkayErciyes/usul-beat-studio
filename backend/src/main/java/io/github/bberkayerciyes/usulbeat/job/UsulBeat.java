package io.github.bberkayerciyes.usulbeat.job;

/** What is left of a beat of the earlier usul studio: enough to list it and to name its files. */
record UsulBeat(String usulId, int bpm, String tempoUnit) {}
