# Build from the repository root: docker build -f backend/Dockerfile .
FROM eclipse-temurin:21.0.13.1_2-jdk-noble AS build
WORKDIR /src/backend
COPY backend/.mvn .mvn
COPY backend/mvnw backend/pom.xml ./
COPY backend/src/main src/main
COPY usul ../usul
COPY sound ../sound
COPY contracts/schemas ../contracts/schemas
# The tests run in CI, they need Docker themselves.
RUN --mount=type=cache,target=/root/.m2 \
    sh ./mvnw -B -ntp -q package -DskipTests \
    && java -Djarmode=tools -jar target/*.jar extract --layers --launcher --destination /layers

FROM eclipse-temurin:21.0.13.1_2-jre-noble
WORKDIR /app
COPY --from=build /layers/dependencies/ ./
COPY --from=build /layers/spring-boot-loader/ ./
COPY --from=build /layers/snapshot-dependencies/ ./
COPY --from=build /layers/application/ ./
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=70", "org.springframework.boot.loader.launch.JarLauncher"]
