import type { SongRequest } from "../api/beatApi.ts";

/**
 * A finished song. Only what it takes to make it again is kept: the same settings give the same files, and the
 * audio has tens of megabytes.
 */
export type StoredBeat = {
  id: string;
  /** ISO 8601, so the order of the texts is the order in time. */
  createdAt: string;
  /** With the tempo, key and seed that were used. */
  request: Required<Omit<SongRequest, "layers">> & Pick<SongRequest, "layers">;
};

export interface BeatStore {
  get(id: string): Promise<StoredBeat | undefined>;
  /** Newest first. */
  newest(count: number): Promise<StoredBeat[]>;
  put(beat: StoredBeat): Promise<void>;
}

const NAME = "rap-beat-demo";
const BEATS = "beats";

export function memoryStore(): BeatStore {
  const beats = new Map<string, StoredBeat>();
  return {
    get: async (id) => beats.get(id),
    newest: async (count) =>
      [...beats.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, count),
    put: async (beat) => void beats.set(beat.id, beat),
  };
}

/** Keeps beats in this browser. Where that is not allowed they last until the page is closed. */
export function browserStore(): BeatStore {
  const fallback = memoryStore();
  let opened: Promise<IDBDatabase> | undefined;
  const open = () => (opened ??= openDatabase());

  async function run<T>(
    action: (beats: IDBObjectStore) => IDBRequest<T>,
    mode: IDBTransactionMode,
  ): Promise<T> {
    const database = await open();
    const transaction = database.transaction(BEATS, mode);
    const request = action(transaction.objectStore(BEATS));
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  return {
    get: async (id) =>
      (await fallback.get(id)) ??
      run<StoredBeat | undefined>((beats) => beats.get(id), "readonly").catch(
        () => undefined,
      ),
    newest: async (count) => {
      const [here, stored] = await Promise.all([
        fallback.newest(count),
        newest(open, count).catch(() => []),
      ]);
      return [...here, ...stored]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, count);
    },
    put: async (beat) => {
      await run((beats) => beats.put(beat), "readwrite").catch(() =>
        fallback.put(beat),
      );
    },
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () =>
      request.result
        .createObjectStore(BEATS, { keyPath: "id" })
        .createIndex("createdAt", "createdAt");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function newest(
  open: () => Promise<IDBDatabase>,
  count: number,
): Promise<StoredBeat[]> {
  const index = (await open())
    .transaction(BEATS)
    .objectStore(BEATS)
    .index("createdAt");
  return new Promise((resolve, reject) => {
    const beats: StoredBeat[] = [];
    const request = index.openCursor(null, "prev");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) beats.push(cursor.value as StoredBeat);
      if (cursor && beats.length < count) cursor.continue();
      else resolve(beats);
    };
  });
}
