package io.github.bberkayerciyes.usulbeat.storage;

import java.net.URI;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("usul.storage")
record StorageProperties(
    URI endpoint, String region, String bucket, String accessKey, String secretKey) {

  @Override
  public String toString() {
    return "StorageProperties[endpoint=%s, bucket=%s]".formatted(endpoint, bucket);
  }
}
