package io.github.bberkayerciyes.usulbeat.catalog;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.Collection;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/styles")
@Tag(name = "styles")
class StyleController {

  private final StyleCatalog catalog;

  StyleController(StyleCatalog catalog) {
    this.catalog = catalog;
  }

  @GetMapping
  @Operation(summary = "List the styles, with their tempo range")
  Collection<Style> list() {
    return catalog.all();
  }
}
