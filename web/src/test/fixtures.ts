import type { Job } from "../api/beatApi.ts";

export function job(changes: Partial<Job> = {}): Job {
  return {
    id: "3f2b8c1a-9d4e-4f6a-8b2c-1e5d7a9c0b3f",
    state: "QUEUED",
    attempt: 1,
    version: 1,
    styleId: "dark-atmos-draft",
    bpm: 144,
    key: "F",
    length: "2min",
    layers: {},
    filesDeleted: false,
    seed: 7,
    modelVersion: "song-v3",
    createdAt: "2026-12-29T10:00:00Z",
    updatedAt: "2026-12-29T10:00:00Z",
    artifacts: [],
    ...changes,
  };
}
