package io.github.bberkayerciyes.usulbeat.catalog;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import org.junit.jupiter.api.Test;

class StyleCatalogTest {

  private final StyleCatalog catalog;

  StyleCatalogTest() throws IOException {
    catalog = new StyleCatalog();
  }

  @Test
  void theStylesOfTheRepositoryAreOffered() {
    assertThat(catalog.all())
        .extracting(Style::id)
        .containsExactly(
            "boom-bap-draft",
            "dark-atmos-draft",
            "dark-atmos-rich-draft",
            "drill-draft",
            "hard-weight-draft",
            "melodic-trap-draft",
            "memphis-phonk-draft");
  }

  @Test
  void aStyleThatExtendsAnotherTakesWhatItDoesNotSay() {
    Style dark = catalog.find("dark-atmos-draft").orElseThrow();
    Style rich = catalog.find("dark-atmos-rich-draft").orElseThrow();
    assertThat(rich.name()).isNotEqualTo(dark.name());
    assertThat(rich.tempo()).isEqualTo(dark.tempo()).isEqualTo(new Style.TempoRange(136, 152));
    assertThat(rich.mode()).isEqualTo(dark.mode()).isEqualTo("harmonic_minor");
  }
}
