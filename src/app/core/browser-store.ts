/**
 * Kleiner Speicher im Browser (IndexedDB) fuer Daten, die beim naechsten Oeffnen sofort da sein sollen. Fehlt er oder ist er
 * gesperrt (privates Fenster), laeuft alles wie ohne: `get` liefert undefined, `put` tut nichts.
 */
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('wohnung', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('daten');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('daten', mode);
      const r = ask(tx.objectStore('daten'));
      tx.oncomplete = () => { db.close(); resolve(r.result as T); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    });
  } catch {
    return undefined;
  }
}

export const storeGet = <T>(key: string) => run<T>('readonly', (s) => s.get(key));
export const storePut = (key: string, value: unknown) => run<void>('readwrite', (s) => s.put(value, key));
