import { emptySnapshot, eventSchema, snapshotSchema, type Event, type Snapshot } from '@/lib/versik';

export type StudyCache = { base: Snapshot; remote: Event[]; initialized: boolean };
export const parseEvents = (value: unknown): Event[] => Array.isArray(value) ? value.flatMap(e => { const v = eventSchema.safeParse(e); return v.success ? [v.data] : []; }) : [];
export const emptyCache = (): StudyCache => ({base: emptySnapshot(), remote: [], initialized: false});
function parse(raw?: Partial<StudyCache>): StudyCache {
  const base = snapshotSchema.safeParse(raw?.base);
  return { base: base.data ?? emptySnapshot(), remote: parseEvents(raw?.remote), initialized: Boolean(raw?.initialized && base.success) };
}
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('versik-local', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('accounts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function readStudyCache(key: string) {
  const db = await open();
  try { return await new Promise<StudyCache>((resolve, reject) => {
    const request = db.transaction('accounts').objectStore('accounts').get(key);
    request.onsuccess = () => resolve(parse(request.result));
    request.onerror = () => reject(request.error);
  }); } finally { db.close(); }
}
export async function mergeStudyCache(key: string, base: Snapshot, remote: Event[], signal?: AbortSignal) {
  const db = await open();
  try { return await new Promise<StudyCache>((resolve, reject) => {
    signal?.throwIfAborted();
    const transaction = db.transaction('accounts', 'readwrite');
    const abort = () => { try { transaction.abort(); } catch { /* Already committed. */ } };
    signal?.addEventListener('abort', abort, { once: true });
    const store = transaction.objectStore('accounts');
    let next: StudyCache;
    const request = store.get(key);
    request.onsuccess = () => {
      const existing = parse(request.result);
      next = { base, remote: [...new Map([...existing.remote, ...remote].map(e => [e.id, e])).values()], initialized: true };
      store.put(next, key);
    };
    transaction.oncomplete = () => { signal?.removeEventListener('abort', abort); resolve(next); };
    transaction.onabort = () => { signal?.removeEventListener('abort', abort); reject(transaction.error ?? signal?.reason); };
  }); } finally { db.close(); }
}
