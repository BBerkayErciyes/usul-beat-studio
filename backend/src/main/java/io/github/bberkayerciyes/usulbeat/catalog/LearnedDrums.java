package io.github.bberkayerciyes.usulbeat.catalog;

/**
 * A drum kit written by a trained model instead of the trap rules: the style and the id of the
 * model in sound/catalog.yaml.
 */
public record LearnedDrums(String style, String model) {}
