// 読み込んだデータを端末（IndexedDB）に保存する。売上データはサーバーへは送らない
import type { Dataset } from './importer';

const DB = 'hourly-sales';
const STORE = 'dataset';
const KEY = 'current';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((res, rej) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    // 書き込みは「トランザクションが終わった」ときに成功とする（容量不足などは abort で届くため）
    t.oncomplete = () => res(req.result);
    t.onabort = () => rej(t.error ?? req.error ?? new Error('保存できませんでした'));
    t.onerror = () => rej(t.error ?? req.error);
  }));
}

export const saveDataset = (d: Dataset) => tx('readwrite', (s) => s.put(d, KEY)).then(() => undefined);
export const loadDataset = () => tx<Dataset | undefined>('readonly', (s) => s.get(KEY));
export const clearDataset = () => tx('readwrite', (s) => s.delete(KEY)).then(() => undefined);
