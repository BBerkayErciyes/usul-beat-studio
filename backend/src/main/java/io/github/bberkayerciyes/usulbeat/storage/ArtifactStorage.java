package io.github.bberkayerciyes.usulbeat.storage;

import java.io.InputStream;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.S3Exception;

/** Reads artifacts through the S3 API. The worker writes them. */
@Component
public class ArtifactStorage implements DisposableBean {

  private final S3Client s3;
  private final String bucket;

  ArtifactStorage(StorageProperties properties) {
    this.bucket = properties.bucket();
    this.s3 =
        S3Client.builder()
            .endpointOverride(properties.endpoint())
            .forcePathStyle(true)
            .region(Region.of(properties.region()))
            .credentialsProvider(
                StaticCredentialsProvider.create(
                    AwsBasicCredentials.create(properties.accessKey(), properties.secretKey())))
            // SeaweedFS does not implement the newer checksum headers in every request.
            .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
            .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
            .httpClient(
                UrlConnectionHttpClient.builder()
                    .connectionTimeout(Duration.ofSeconds(2))
                    .socketTimeout(Duration.ofSeconds(10))
                    .build())
            .build();
  }

  public record ObjectInfo(long size, String etag) {}

  /** For an object that must exist. */
  public ObjectInfo info(String key) {
    return find(key).orElseThrow(() -> new StorageException("missing " + key, null));
  }

  public Optional<ObjectInfo> find(String key) {
    try {
      var head = s3.headObject(request -> request.bucket(bucket).key(key));
      return Optional.of(new ObjectInfo(head.contentLength(), head.eTag()));
    } catch (S3Exception e) {
      if (e.statusCode() == 404) {
        return Optional.empty();
      }
      throw new StorageException("cannot read " + key, e);
    } catch (SdkException e) {
      throw new StorageException("cannot read " + key, e);
    }
  }

  /** The bytes from first to last, both included. The caller closes the stream. */
  public InputStream open(String key, long first, long last) {
    try {
      return s3.getObject(
          request -> request.bucket(bucket).key(key).range("bytes=" + first + "-" + last));
    } catch (SdkException e) {
      throw new StorageException("cannot read " + key, e);
    }
  }

  /** A key that does not exist is not an error. */
  public void delete(List<String> keys) {
    for (String key : keys) {
      try {
        s3.deleteObject(request -> request.bucket(bucket).key(key));
      } catch (S3Exception e) {
        if (e.statusCode() != 404) {
          throw new StorageException("cannot delete " + key, e);
        }
      } catch (SdkException e) {
        throw new StorageException("cannot delete " + key, e);
      }
    }
  }

  @Override
  public void destroy() {
    s3.close();
  }
}
