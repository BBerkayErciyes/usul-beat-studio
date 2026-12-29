package io.github.bberkayerciyes.usulbeat.catalog;

/** What a client needs to know about a style. Its notes and sounds stay in the style file. */
public record Style(String id, String name, TempoRange tempo, String mode) {

  /** Quarter notes per minute. */
  public record TempoRange(int min, int max) {

    public boolean contains(int bpm) {
      return min <= bpm && bpm <= max;
    }
  }
}
