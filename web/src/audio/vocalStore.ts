import type { Vocal } from './vocal.ts'

const NAME = 'usul-beat-vocals'
const STORE = 'vocals'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode)
      const request = action(transaction.objectStore(STORE))
      // Only now is it on the disk. A full disk ends in an abort.
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

/** The voices, in this browser and nowhere else. */
export const vocalStore = {
  load: (key: string) => run<Vocal | undefined>('readonly', (store) => store.get(key)),
  save: (key: string, vocal: Vocal) => run('readwrite', (store) => store.put(vocal, key)),
  remove: (key: string) => run('readwrite', (store) => store.delete(key)),
}
export type VocalStore = typeof vocalStore
