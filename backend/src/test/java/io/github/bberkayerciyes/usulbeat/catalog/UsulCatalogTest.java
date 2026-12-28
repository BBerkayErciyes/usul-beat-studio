package io.github.bberkayerciyes.usulbeat.catalog;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class UsulCatalogTest {

  private final UsulCatalog catalog = new UsulCatalog(new SoundCatalog());

  UsulCatalogTest() throws IOException {}

  @Test
  void readsEveryPlayableTemplateOfTheRepository() throws IOException {
    List<String> playable;
    try (var files = Files.list(Path.of("..", "usul", "templates"))) {
      playable =
          files
              .filter(UsulCatalogTest::isPlayable)
              .map(file -> file.getFileName().toString().replace(".yaml", ""))
              .toList();
    }
    assertThat(catalog.all()).extracting(Usul::id).containsExactlyInAnyOrderElementsOf(playable);
    assertThat(catalog.find("example-9-8-2223")).as("format 1").isEmpty();
  }

  @Test
  void showsWhatTheTemplateSays() {
    Usul roman = catalog.find("roman-9-8-2223").orElseThrow();
    assertThat(roman.meter()).isEqualTo("9/8");
    assertThat(roman.grouping()).containsExactly(2, 2, 2, 3);
    assertThat(roman.tempo()).isEqualTo(new Usul.TempoRange(TempoUnit.QUARTER, 60, 160));
    assertThat(roman.verifiedByMusician()).isFalse();
  }

  @Test
  void onlyFourFourHasLearnedDrums() {
    assertThat(catalog.find("darbuka-4-4-maqsum").orElseThrow().drumStyles())
        .containsExactly("rock", "funk", "hiphop");
    assertThat(catalog.find("roman-9-8-2223").orElseThrow().drumStyles()).isEmpty();
  }

  /** 60 to 160 quarter notes are 120 to 320 eighth notes. */
  @ParameterizedTest
  @CsvSource({
    "59,QUARTER,false", "60,QUARTER,true", "160,QUARTER,true", "161,QUARTER,false",
    "119,EIGHTH,false", "120,EIGHTH,true", "320,EIGHTH,true", "321,EIGHTH,false",
    "2147483647,QUARTER,false"
  })
  void tempoRangeComparesTheRealTempo(int bpm, TempoUnit unit, boolean allowed) {
    Usul roman = catalog.find("roman-9-8-2223").orElseThrow();
    assertThat(roman.tempo().contains(new Tempo(bpm, unit))).isEqualTo(allowed);
  }

  @Test
  void eighthNotesBecomeQuarterNotesWithoutRounding() {
    assertThat(new Tempo(221, TempoUnit.EIGHTH).quarterNotesPerMinute()).isEqualTo(110.5);
    assertThat(new Tempo(110, TempoUnit.QUARTER).quarterNotesPerMinute()).isEqualTo(110);
  }

  private static boolean isPlayable(Path file) {
    try {
      return Files.readString(file).contains("\nformat_version:");
    } catch (IOException e) {
      throw new java.io.UncheckedIOException(e);
    }
  }
}
