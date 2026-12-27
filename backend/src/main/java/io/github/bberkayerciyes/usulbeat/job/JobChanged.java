package io.github.bberkayerciyes.usulbeat.job;

/** Published in the transaction that changed the job. Listeners run after the commit. */
record JobChanged(Job job) {}
