package io.github.bberkayerciyes.usulbeat.job;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Open event streams of this instance.
 *
 * <p>A stream is registered before the job is read, and sends only versions higher than the last
 * one. So no update is lost between the two steps, whatever their order. Each send runs in its own
 * virtual thread, so a slow client blocks neither the event consumer nor other clients.
 */
@Component
class JobStreams implements DisposableBean {

  private final Map<UUID, Set<Stream>> streams = new ConcurrentHashMap<>();
  private final ExecutorService senders = Executors.newVirtualThreadPerTaskExecutor();
  private final JobService service;
  private final JobProperties properties;

  JobStreams(JobService service, JobProperties properties) {
    this.service = service;
    this.properties = properties;
  }

  SseEmitter open(UUID jobId) {
    var stream = new Stream(jobId, new SseEmitter(properties.streamMaxAge().toMillis()));
    register(stream);
    try {
      Job job = service.get(jobId);
      senders.execute(() -> stream.send(job));
    } catch (RuntimeException e) {
      remove(stream);
      throw e;
    }
    return stream.emitter;
  }

  @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
  void onChange(JobChanged change) {
    Job job = change.job();
    streams
        .getOrDefault(job.id(), Set.of())
        .forEach(stream -> senders.execute(() -> stream.send(job)));
  }

  @Scheduled(fixedDelayString = "${usul.jobs.stream-heartbeat}")
  void sendHeartbeats() {
    streams.values().forEach(set -> set.forEach(stream -> senders.execute(stream::sendHeartbeat)));
  }

  /** Runs before the web server waits for open requests, which would otherwise include streams. */
  @EventListener(ContextClosedEvent.class)
  void closeAll() {
    streams.values().forEach(set -> set.forEach(stream -> stream.emitter.complete()));
  }

  @Override
  public void destroy() {
    senders.shutdownNow();
  }

  int openStreams() {
    return streams.values().stream().mapToInt(Set::size).sum();
  }

  private void register(Stream stream) {
    stream.emitter.onCompletion(() -> remove(stream));
    stream.emitter.onTimeout(stream.emitter::complete);
    stream.emitter.onError(error -> remove(stream));
    streams.compute(
        stream.jobId,
        (id, set) -> {
          Set<Stream> result = set == null ? ConcurrentHashMap.newKeySet() : set;
          result.add(stream);
          return result;
        });
  }

  private void remove(Stream stream) {
    streams.computeIfPresent(
        stream.jobId,
        (id, set) -> {
          set.remove(stream);
          return set.isEmpty() ? null : set;
        });
  }

  private final class Stream {

    private final UUID jobId;
    private final SseEmitter emitter;
    private final ReentrantLock lock = new ReentrantLock();
    private long sentVersion;

    private Stream(UUID jobId, SseEmitter emitter) {
      this.jobId = jobId;
      this.emitter = emitter;
    }

    private void send(Job job) {
      lock.lock();
      try {
        if (job.version() <= sentVersion) {
          return;
        }
        sentVersion = job.version();
        emitter.send(
            SseEmitter.event()
                .id(Long.toString(job.version()))
                .name("state")
                .data(JobView.of(job, service.isVerified(job), service.isEditable(job))));
        if (job.state().isTerminal()) {
          remove(this);
          emitter.complete();
        }
      } catch (IOException | IllegalStateException e) {
        close(e);
      } finally {
        lock.unlock();
      }
    }

    /**
     * Removes the stream itself. The emitter's callbacks are not called when it ends before Spring
     * has started the response, for example because the job was finished already.
     */
    private void close(Exception clientIsGone) {
      remove(this);
      emitter.completeWithError(clientIsGone);
    }

    private void sendHeartbeat() {
      // A send in progress keeps the connection alive by itself.
      if (lock.tryLock()) {
        try {
          emitter.send(SseEmitter.event().comment("heartbeat"));
        } catch (IOException | IllegalStateException e) {
          close(e);
        } finally {
          lock.unlock();
        }
      }
    }
  }
}
