package io.github.bberkayerciyes.usulbeat.job;

import io.github.bberkayerciyes.usulbeat.catalog.LearnedDrums;
import io.github.bberkayerciyes.usulbeat.catalog.Sound;
import io.github.bberkayerciyes.usulbeat.catalog.Tempo;
import io.github.bberkayerciyes.usulbeat.catalog.TempoUnit;
import io.github.bberkayerciyes.usulbeat.messaging.WorkerEvent.StoredFile;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class JobRepository {

  private static final String OPEN = "state IN ('QUEUED', 'GENERATING', 'RENDERING')";
  // Any fixed number. It is the name of the lock.
  private static final long CREATE_LOCK = 7_309_454_022L;

  private final JdbcClient jdbc;

  JobRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  record Keyed(UUID jobId, String requestHash) {}

  /** Held until the transaction ends. Jobs are created one after another, so the limit is exact. */
  void lockCreation() {
    jdbc.sql("SELECT pg_advisory_xact_lock(?)").param(CREATE_LOCK).query((rs, row) -> 1).single();
  }

  void insert(Job job, String idempotencyKey, String requestHash) {
    JobParameters parameters = job.parameters();
    jdbc.sql(
            """
            INSERT INTO job (id, state, attempt, version, usul_id, tempo_bpm, tempo_unit, density,
              variation, groove, seed, model_version, kit, mix_preset, parent_id, idempotency_key,
              request_hash, created_at, updated_at, drum_style, drum_model)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """)
        .params(
            job.id(),
            job.state().name(),
            job.attempt(),
            job.version(),
            parameters.usulId(),
            parameters.tempo().bpm(),
            parameters.tempo().unit().name(),
            parameters.density(),
            parameters.variation(),
            parameters.groove(),
            job.seed(),
            job.modelVersion(),
            job.sound().kit(),
            job.sound().mixPreset(),
            job.parentId(),
            idempotencyKey,
            requestHash,
            timestamp(job.createdAt()),
            timestamp(job.updatedAt()),
            job.drums() == null ? null : job.drums().style(),
            job.drums() == null ? null : job.drums().model())
        .update();
  }

  void insertEdit(UUID jobId, String content) {
    jdbc.sql("INSERT INTO job_edit (job_id, content) VALUES (?, CAST(? AS jsonb))")
        .params(jobId, content)
        .update();
  }

  Optional<String> findEdit(UUID jobId) {
    return jdbc.sql("SELECT content FROM job_edit WHERE job_id = ?")
        .param(jobId)
        .query(String.class)
        .optional();
  }

  /** Saves what can change. Call it only with a job that was read with a lock. */
  void update(Job job) {
    jdbc.sql(
            """
            UPDATE job SET state = ?, attempt = ?, version = ?, updated_at = ?, started_at = ?,
              finished_at = ?, error_code = ?, error_detail = ?, midi_size = ?, midi_sha256 = ?,
              wav_size = ?, wav_sha256 = ?
            WHERE id = ?
            """)
        .params(
            job.state().name(),
            job.attempt(),
            job.version(),
            timestamp(job.updatedAt()),
            timestamp(job.startedAt()),
            timestamp(job.finishedAt()),
            job.errorCode(),
            job.errorDetail(),
            job.midi() == null ? null : job.midi().size(),
            job.midi() == null ? null : job.midi().sha256(),
            job.wav() == null ? null : job.wav().size(),
            job.wav() == null ? null : job.wav().sha256(),
            job.id())
        .update();
  }

  Optional<Job> find(UUID id) {
    return jdbc.sql("SELECT * FROM job WHERE id = ?")
        .param(id)
        .query(JobRepository::map)
        .optional();
  }

  Optional<Job> findAndLock(UUID id) {
    return jdbc.sql("SELECT * FROM job WHERE id = ? FOR UPDATE")
        .param(id)
        .query(JobRepository::map)
        .optional();
  }

  Optional<Keyed> findByIdempotencyKey(String key) {
    return jdbc.sql("SELECT id, request_hash FROM job WHERE idempotency_key = ?")
        .param(key)
        .query((rs, row) -> new Keyed(rs.getObject(1, UUID.class), rs.getString(2)))
        .optional();
  }

  /** Jobs that wait or run for too long. Rows that another instance holds are skipped. */
  List<Job> findStuckAndLock(Instant queuedBefore, Instant runningBefore) {
    return jdbc.sql(
            """
            SELECT * FROM job
            WHERE (state = 'QUEUED' AND updated_at < ?)
              OR (state IN ('GENERATING', 'RENDERING') AND updated_at < ?)
            ORDER BY updated_at LIMIT 100 FOR UPDATE SKIP LOCKED
            """)
        .params(timestamp(queuedBefore), timestamp(runningBefore))
        .query(JobRepository::map)
        .list();
  }

  List<Job> list(JobState state, int limit, long offset) {
    String name = state == null ? null : state.name();
    return jdbc.sql(
            """
            SELECT * FROM job WHERE (CAST(:state AS text) IS NULL OR state = :state)
            ORDER BY created_at DESC, id DESC LIMIT :limit OFFSET :offset
            """)
        .param("state", name)
        .param("limit", limit)
        .param("offset", offset)
        .query(JobRepository::map)
        .list();
  }

  long count(JobState state) {
    return jdbc.sql(
            "SELECT count(*) FROM job WHERE (CAST(:state AS text) IS NULL OR state = :state)")
        .param("state", state == null ? null : state.name())
        .query(Long.class)
        .single();
  }

  long countOpen() {
    return jdbc.sql("SELECT count(*) FROM job WHERE " + OPEN).query(Long.class).single();
  }

  Map<JobState, Long> countByState() {
    Map<JobState, Long> counts = new EnumMap<>(JobState.class);
    for (JobState state : JobState.values()) {
      counts.put(state, 0L);
    }
    jdbc.sql("SELECT state, count(*) FROM job GROUP BY state")
        .query(rs -> {
          counts.put(JobState.valueOf(rs.getString(1)), rs.getLong(2));
        });
    return counts;
  }

  private static Job map(ResultSet rs, int row) throws SQLException {
    return new Job(
        rs.getObject("id", UUID.class),
        JobState.valueOf(rs.getString("state")),
        rs.getInt("attempt"),
        rs.getLong("version"),
        new JobParameters(
            rs.getString("usul_id"),
            new Tempo(rs.getInt("tempo_bpm"), TempoUnit.valueOf(rs.getString("tempo_unit"))),
            rs.getDouble("density"),
            rs.getDouble("variation"),
            rs.getDouble("groove")),
        new Sound(rs.getString("kit"), rs.getString("mix_preset")),
        drums(rs),
        rs.getLong("seed"),
        rs.getString("model_version"),
        rs.getObject("parent_id", UUID.class),
        instant(rs, "created_at"),
        instant(rs, "updated_at"),
        instant(rs, "started_at"),
        instant(rs, "finished_at"),
        rs.getString("error_code"),
        rs.getString("error_detail"),
        file(rs, "midi"),
        file(rs, "wav"));
  }

  private static LearnedDrums drums(ResultSet rs) throws SQLException {
    String style = rs.getString("drum_style");
    return style == null ? null : new LearnedDrums(style, rs.getString("drum_model"));
  }

  private static StoredFile file(ResultSet rs, String name) throws SQLException {
    String sha256 = rs.getString(name + "_sha256");
    return sha256 == null ? null : new StoredFile(rs.getLong(name + "_size"), sha256);
  }

  private static Instant instant(ResultSet rs, String column) throws SQLException {
    Timestamp value = rs.getTimestamp(column);
    return value == null ? null : value.toInstant();
  }

  private static Timestamp timestamp(Instant instant) {
    return instant == null ? null : Timestamp.from(instant);
  }
}
