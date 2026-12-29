package io.github.bberkayerciyes.usulbeat.library;

import java.nio.file.Path;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("usul.library")
record LibraryProperties(Path directory) {}
