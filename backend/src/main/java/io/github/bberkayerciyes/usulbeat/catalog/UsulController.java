package io.github.bberkayerciyes.usulbeat.catalog;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.Collection;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/usuls")
@Tag(name = "usuls")
class UsulController {

  private final UsulCatalog catalog;

  UsulController(UsulCatalog catalog) {
    this.catalog = catalog;
  }

  @GetMapping
  @Operation(
      summary = "List the playable usul templates",
      description =
          "The patterns come from published sources. verifiedByMusician says whether a musician has"
              + " checked the template.")
  Collection<Usul> list() {
    return catalog.all();
  }
}
