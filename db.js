// Lokale Speicherung (IndexedDB). Nichts verlässt das Gerät.
let dbp;
function open() {
  return dbp ||= new Promise((ok, fail) => {
    const r = indexedDB.open('mahlzeiten', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meals', { keyPath: 'id' }); r.result.createObjectStore('foods', { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
  });
}
async function run(store, mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction(store, mode); const req = fn(tx.objectStore(store));
    tx.oncomplete = () => ok(req && req.result); tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
export const all = s => run(s, 'readonly', o => o.getAll());
export const get = (s, id) => run(s, 'readonly', o => o.get(id));
export const put = (s, v) => run(s, 'readwrite', o => o.put(v));
export const del = (s, id) => run(s, 'readwrite', o => o.delete(id));
