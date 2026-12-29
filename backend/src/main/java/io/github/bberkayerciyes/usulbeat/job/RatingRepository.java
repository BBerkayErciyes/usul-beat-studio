package io.github.bberkayerciyes.usulbeat.job;

import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Repository
class RatingRepository {

  private static final TypeReference<Map<String, String>> LAYERS = new TypeReference<>() {};

  private final JdbcClient jdbc;
  private final JsonMapper json;

  RatingRepository(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  /** The recipe of a job never changes, so only the opinion is replaced. */
  void save(Rating rating) {
    jdbc.sql(
            """
            INSERT INTO rating (job_id, liked, rated_at, style_id, tempo_bpm, song_key, song_length,
              seed, layers, model_version)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (job_id) DO UPDATE SET liked = EXCLUDED.liked, rated_at = EXCLUDED.rated_at
            """)
        .params(
            rating.jobId(),
            rating.liked(),
            Timestamp.from(rating.ratedAt()),
            rating.styleId(),
            rating.bpm(),
            rating.key(),
            rating.length(),
            rating.seed(),
            json.writeValueAsString(rating.layers()),
            rating.modelVersion())
        .update();
  }

  void delete(UUID jobId) {
    jdbc.sql("DELETE FROM rating WHERE job_id = ?").param(jobId).update();
  }

  /** Newest first. */
  List<Rating> all() {
    return jdbc.sql("SELECT * FROM rating ORDER BY rated_at DESC, job_id")
        .query((rs, row) ->
            new Rating(
                rs.getObject("job_id", UUID.class),
                rs.getBoolean("liked"),
                rs.getTimestamp("rated_at").toInstant(),
                rs.getString("style_id"),
                rs.getInt("tempo_bpm"),
                rs.getString("song_key"),
                rs.getString("song_length"),
                rs.getLong("seed"),
                rs.getString("model_version"),
                json.readValue(rs.getString("layers"), LAYERS)))
        .list();
  }
}
