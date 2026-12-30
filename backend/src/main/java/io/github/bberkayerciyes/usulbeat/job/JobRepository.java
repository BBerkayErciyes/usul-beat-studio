package io.github.bberkayerciyes.usulbeat.job;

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
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
class JobRepository {

  private static final TypeReference<Map<String, String>> LAYERS = new TypeReference<>() {};
  private static final String OPEN = "state IN ('QUEUED', 'GENERATING', 'RENDERING')";
  // Any fixed number. It is the name of the lock.
  private static final long CREATE_LOCK = 7_309_454_022L;

  private final JdbcClient jdbc;
  private final JsonMapper json;

  JobRepository(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  record Keyed(UUID jobId, String requestHash) {}

  /** Held until the transaction ends. Jobs are created one after another, so the limit is exact. */
  void lockCreation() {
    jdbc.sql("SELECT pg_advisory_xact_lock(?)").param(CREATE_LOCK).query((rs, row) -> 1).single();
  }

  void insert(Job job, String idempotencyKey, String requestHash) {
    SongSettings song = job.song();
    jdbc.sql(
            """
            INSERT INTO job (id, parent_id, state, attempt, version, style_id, tempo_bpm, song_key, song_length,
              layers, files_state, seed, model_version, idempotency_key, request_hash, created_at,
              updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """)
        .params(
            job.id(),
            job.parentId(),
            job.state().name(),
            job.attempt(),
            job.version(),
            song.styleId(),
            song.bpm(),
            song.key(),
            song.length().value(),
            json.writeValueAsString(song.layers()),
            job.filesState().name(),
            job.seed(),
            job.modelVersion(),
            idempotencyKey,
            requestHash,
            timestamp(job.createdAt()),
            timestamp(job.updatedAt()))
        .update();
  }

  void insertSong(UUID id, JsonNode song) {
    jdbc.sql("INSERT INTO song_edit (job_id, song) VALUES (?, ?)")
        .params(id, json.writeValueAsString(song))
        .update();
  }

  /** The notes of an edited song. */
  Optional<JsonNode> findSong(UUID id) {
    return jdbc.sql("SELECT song FROM song_edit WHERE job_id = ?")
        .param(id)
        .query(String.class)
        .optional()
        .map(json::readTree);
  }

  /** Saves what can change. Call it only with a job that was read with a lock. */
  void update(Job job) {
    Job.Files files = job.files();
    var statement =
        jdbc.sql(
                """
                UPDATE job SET state = :state, attempt = :attempt, version = :version,
                  updated_at = :updated, started_at = :started, finished_at = :finished,
                  error_code = :code, error_detail = :detail, tempo_bpm = :bpm, song_key = :key,
                  midi_size = :midiSize, midi_sha256 = :midiSha, wav_size = :wavSize,
                  wav_sha256 = :wavSha, loop_size = :loopSize, loop_sha256 = :loopSha,
                  stems_size = :stemsSize, stems_sha256 = :stemsSha,
                  stems_state = :stemsState
                WHERE id = :id
                """)
            .param("state", job.state().name())
            .param("attempt", job.attempt())
            .param("version", job.version())
            .param("updated", timestamp(job.updatedAt()))
            .param("started", timestamp(job.startedAt()))
            .param("finished", timestamp(job.finishedAt()))
            .param("code", job.errorCode())
            .param("detail", job.errorDetail())
            .param("bpm", tempo(job))
            .param("key", job.song() == null ? null : job.song().key())
            .param("stemsState", job.stemsState() == null ? null : job.stemsState().name())
            .param("id", job.id());
    statement = file(statement, "midi", files == null ? null : files.midi());
    statement = file(statement, "wav", files == null ? null : files.wav());
    statement = file(statement, "loop", files == null ? null : files.loop());
    file(statement, "stems", files == null ? null : files.stems()).update();
  }

  /** Null while the seed has not chosen the tempo. A conditional expression would unbox it. */
  private static Integer tempo(Job job) {
    if (job.song() == null) {
      return job.usul().bpm();
    }
    return job.song().bpm();
  }

  private static JdbcClient.StatementSpec file(
      JdbcClient.StatementSpec statement, String name, StoredFile file) {
    return statement
        .param(name + "Size", file == null ? null : file.size())
        .param(name + "Sha", file == null ? null : file.sha256());
  }

  Optional<Job> find(UUID id) {
    return jdbc.sql("SELECT * FROM job WHERE id = ?").param(id).query(this::map).optional();
  }

  Optional<Job> findAndLock(UUID id) {
    return jdbc.sql("SELECT * FROM job WHERE id = ? FOR UPDATE")
        .param(id)
        .query(this::map)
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
              OR (stems_state = 'MAKING' AND updated_at < ?)
            ORDER BY updated_at LIMIT 100 FOR UPDATE SKIP LOCKED
            """)
        .params(timestamp(queuedBefore), timestamp(runningBefore), timestamp(queuedBefore))
        .query(this::map)
        .list();
  }

  /** Marks the files of every earlier song that has ended. */
  void expireFilesBefore(Job job) {
    jdbc.sql(
            """
            UPDATE job SET files_state = 'EXPIRED', version = version + 1
            WHERE files_state = 'TEMPORARY' AND state IN ('COMPLETED', 'FAILED')
              AND created_at < ? AND id <> ?
            """)
        .params(timestamp(job.createdAt()), job.id())
        .update();
  }

  /** After the files were deleted, a late stems file would be left behind: delete once more. */
  void expireFiles(UUID id) {
    jdbc.sql("UPDATE job SET files_state = 'EXPIRED' WHERE id = ?").param(id).update();
  }

  List<UUID> findExpiredAndLock() {
    return jdbc.sql(
            "SELECT id FROM job WHERE files_state = 'EXPIRED' LIMIT 20 FOR UPDATE SKIP LOCKED")
        .query(UUID.class)
        .list();
  }

  void markFilesDeleted(UUID id) {
    jdbc.sql("UPDATE job SET files_state = 'DELETED' WHERE id = ?").param(id).update();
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
        .query(this::map)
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

  private Job map(ResultSet rs, int row) throws SQLException {
    String styleId = rs.getString("style_id");
    SongSettings song =
        styleId == null
            ? null
            : new SongSettings(
                styleId,
                rs.getObject("tempo_bpm", Integer.class),
                rs.getString("song_key"),
                SongLength.of(rs.getString("song_length")),
                json.readValue(rs.getString("layers"), LAYERS));
    UsulBeat usul =
        styleId != null
            ? null
            : new UsulBeat(
                rs.getString("usul_id"), rs.getInt("tempo_bpm"), rs.getString("tempo_unit"));
    var files =
        new Job.Files(file(rs, "midi"), file(rs, "wav"), file(rs, "loop"), file(rs, "stems"));
    String stems = rs.getString("stems_state");
    return new Job(
        rs.getObject("id", UUID.class),
        rs.getObject("parent_id", UUID.class),
        JobState.valueOf(rs.getString("state")),
        rs.getInt("attempt"),
        rs.getLong("version"),
        song,
        usul,
        rs.getLong("seed"),
        rs.getString("model_version"),
        instant(rs, "created_at"),
        instant(rs, "updated_at"),
        instant(rs, "started_at"),
        instant(rs, "finished_at"),
        rs.getString("error_code"),
        rs.getString("error_detail"),
        files.midi() == null && files.loop() == null ? null : files,
        FilesState.valueOf(rs.getString("files_state")),
        stems == null ? null : StemsState.valueOf(stems));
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
