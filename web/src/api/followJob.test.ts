import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { job } from "../test/fixtures.ts";
import type { Job } from "./beatApi.ts";
import { ApiError, UnreachableError } from "./errors.ts";
import { followJob } from "./followJob.ts";

class FakeStream {
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  #onState: (event: { data: string }) => void = () => {};

  addEventListener(name: string, listener: (event: { data: string }) => void) {
    expect(name).toBe("state");
    this.#onState = listener;
  }
  close() {
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  send(state: Job) {
    this.#onState({ data: JSON.stringify(state) });
  }
  /** The connection is lost, the browser tries again by itself. */
  interrupt() {
    this.readyState = 0;
    this.onerror?.();
  }
  /** The server answered with an error, the browser gives up. */
  refuse() {
    this.readyState = 2;
    this.onerror?.();
  }
}

let streams: FakeStream[];
let versions: number[];
let connected: boolean[];
let errors: unknown[];
const getJob = vi.fn<(signal: AbortSignal) => Promise<Job>>();

function follow() {
  return followJob(
    {
      getJob,
      openStream: () => {
        const stream = new FakeStream();
        streams.push(stream);
        return stream as unknown as EventSource;
      },
    },
    {
      onJob: ({ version }) => versions.push(version),
      onConnection: (state) => connected.push(state),
      onError: (error) => errors.push(error),
    },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  getJob.mockReset();
  streams = [];
  versions = [];
  connected = [];
  errors = [];
});
afterEach(() => vi.useRealTimers());

test("reports each version once and in order", () => {
  follow();
  for (const version of [0, 1, 1, 0, 2]) streams[0].send(job({ version }));
  expect(versions).toEqual([0, 1, 2]);
});

test("closes the stream after the final state", () => {
  follow();
  streams[0].send(job({ version: 3, state: "COMPLETED" }));
  expect(streams[0].readyState).toBe(2);
  streams[0].refuse();
  vi.runAllTimers();
  expect(streams).toHaveLength(1);
  expect(connected).toEqual([]);
});

test("closes the stream when nobody is interested any more", () => {
  const stop = follow();
  stop();
  expect(streams[0].readyState).toBe(2);
  streams[0].send(job({ version: 1 }));
  expect(versions).toEqual([]);
});

test("leaves a short interruption to the browser", () => {
  follow();
  streams[0].open();
  streams[0].interrupt();
  vi.runAllTimers();
  expect(connected).toEqual([true, false]);
  expect(streams).toHaveLength(1);
  expect(getJob).not.toHaveBeenCalled();
});

test("opens a new stream after the server refused one, and does not repeat old versions", async () => {
  follow();
  streams[0].send(job({ version: 1 }));
  streams[0].refuse();
  getJob.mockResolvedValueOnce(job({ version: 2 }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(streams).toHaveLength(2);
  streams[1].send(job({ version: 2 }));
  streams[1].send(job({ version: 3, state: "FAILED" }));
  expect(versions).toEqual([1, 2, 3]);
});

test("needs no new stream if the job ended in the meantime", async () => {
  follow();
  streams[0].refuse();
  getJob.mockResolvedValueOnce(job({ version: 4, state: "COMPLETED" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(versions).toEqual([4]);
  expect(streams).toHaveLength(1);
});

test("waits longer after every failure while the backend is away", async () => {
  follow();
  getJob.mockRejectedValue(new UnreachableError());
  streams[0].refuse();
  await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000);
  expect(getJob).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(7999);
  expect(getJob).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(getJob).toHaveBeenCalledTimes(4);
  expect(errors).toEqual([]);
});

test("gives up when the job does not exist", async () => {
  follow();
  const missing = new ApiError(404, { code: "JOB_NOT_FOUND" });
  getJob.mockRejectedValueOnce(missing);
  streams[0].refuse();
  await vi.runAllTimersAsync();
  expect(errors).toEqual([missing]);
  expect(streams).toHaveLength(1);
});

test("stops waiting for a new stream after unmount", async () => {
  const stop = follow();
  streams[0].refuse();
  stop();
  await vi.runAllTimersAsync();
  expect(getJob).not.toHaveBeenCalled();
});
