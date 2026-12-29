package io.github.bberkayerciyes.usulbeat.catalog;

import java.util.List;

/** What a client needs to know about a style. Its notes and sounds stay in the style file. */
public record Style(String id, String name, TempoRange tempo, String mode, List<Layer> layers) {

  /** The sounds that can be chosen for a layer, next to "auto" and "off". */
  public record Layer(String id, List<String> sounds) {}

  /** Quarter notes per minute. */
  public record TempoRange(int min, int max) {

    public boolean contains(int bpm) {
      return min <= bpm && bpm <= max;
    }
  }
}
