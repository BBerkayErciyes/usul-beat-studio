package io.github.bberkayerciyes.usulbeat;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ModuleStructureTest {

  private final ApplicationModules modules = ApplicationModules.of(UsulBeatApplication.class);

  @Test
  void hasTheAgreedModules() {
    assertThat(modules.stream().map(module -> module.getIdentifier().toString()))
        .containsExactlyInAnyOrder("job", "catalog", "storage", "messaging", "library");
  }

  @Test
  void modulesUseOnlyTheirAllowedDependencies() {
    modules.verify();
  }
}
