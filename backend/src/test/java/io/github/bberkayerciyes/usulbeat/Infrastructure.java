package io.github.bberkayerciyes.usulbeat;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.rabbitmq.RabbitMQContainer;

/** The same image versions as docker-compose.yml. Every test class shares one application. */
@TestConfiguration(proxyBeanMethods = false)
public class Infrastructure {

  static final int S3_PORT = 8333;

  @Bean
  @ServiceConnection
  PostgreSQLContainer postgres() {
    return new PostgreSQLContainer("postgres:18.7-alpine3.25");
  }

  @Bean
  @ServiceConnection
  RabbitMQContainer rabbit() {
    return new RabbitMQContainer("rabbitmq:4.4.2-management-alpine");
  }

  @Bean
  GenericContainer<?> seaweedfs() {
    return new GenericContainer<>("chrislusf/seaweedfs:4.59")
        .withCommand(
            "server -dir=/data -ip.bind=0.0.0.0 -master.volumeSizeLimitMB=1024 -volume.max=100"
                + " -filer -s3 -s3.port="
                + S3_PORT)
        .withEnv("AWS_ACCESS_KEY_ID", "test")
        .withEnv("AWS_SECRET_ACCESS_KEY", "test-secret")
        .withExposedPorts(S3_PORT)
        .waitingFor(Wait.forHttp("/healthz").forPort(S3_PORT));
  }

  @Bean
  DynamicPropertyRegistrar storageProperties(GenericContainer<?> seaweedfs) {
    return registry -> {
      registry.add(
          "usul.storage.endpoint",
          () -> "http://" + seaweedfs.getHost() + ":" + seaweedfs.getMappedPort(S3_PORT));
      registry.add("usul.storage.access-key", () -> "test");
      registry.add("usul.storage.secret-key", () -> "test-secret");
    };
  }
}
