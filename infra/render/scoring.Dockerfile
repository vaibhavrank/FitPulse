# The scoring service for a very small server (Render's free plan: 0.1 CPU, 512 MB).
# Build it from the repository's main folder. It differs from the service's own Dockerfile:
# - An archive of already loaded classes and lighter JVM settings shorten the start.
# - The database setup scripts are included, and run at every start.

FROM maven:3.9.9-eclipse-temurin-21 AS build
WORKDIR /workspace
COPY services/scoring-springboot/pom.xml ./
RUN mvn -B -q dependency:go-offline
COPY services/scoring-springboot/src ./src
RUN mvn -B -q package -DskipTests \
    && java -Djarmode=tools -jar target/scoring-springboot-*.jar extract --destination app \
    && mv app/scoring-springboot-*.jar app/app.jar

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /workspace/app ./
COPY infra/postgres/init ./database

ENV JAVA_TOOL_OPTIONS="-XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:MaxRAMPercentage=40 -Xss512k"

# Start once without a database, only to record which classes to keep in the archive.
RUN JWT_SECRET=only-used-while-building-the-image-0123456789 EVENT_QUEUE=postgres \
    java -XX:ArchiveClassesAtExit=app.jsa -Dspring.context.exit=onRefresh \
    -Dspring.jpa.hibernate.ddl-auto=none \
    -Dspring.jpa.database-platform=org.hibernate.dialect.PostgreSQLDialect \
    -Dspring.jpa.properties.hibernate.boot.allow_jdbc_metadata_access=false \
    -jar app.jar \
    && test -s app.jsa

ENV SPRING_SQL_INIT_MODE=always \
    SPRING_SQL_INIT_SCHEMA_LOCATIONS=file:/app/database/*.sql

EXPOSE 8080
ENTRYPOINT ["java", "-XX:SharedArchiveFile=app.jsa", "-jar", "app.jar"]
