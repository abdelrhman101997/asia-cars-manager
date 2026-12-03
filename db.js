/* IndexedDB layer. Data lives only in the browser; app updates never touch it. */
const DB = (() => {
  let db;
  const open = () => db ? Promise.resolve(db) : new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('IndexedDB غير متاح'));
    const r = indexedDB.open('asiacars', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('cars', { keyPath: 'id' }); d.createObjectStore('txs', { keyPath: 'id' }); d.createObjectStore('meta', { keyPath: 'key' }); };
    r.onsuccess = () => { db = r.result; res(db); };
    r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('قاعدة البيانات محجوبة بواسطة تبويب آخر'));
  });
  const run = async (stores, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(stores, mode); const r = fn(t);
      t.oncomplete = () => res(r && r.result); t.onerror = t.onabort = () => rej(t.error);
    });
  };
  async function load() {
    const d = await open();
    const all = n => new Promise((res, rej) => { const q = d.transaction(n).objectStore(n).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const [cars, txs, meta] = await Promise.all([all('cars'), all('txs'), all('meta')]);
    const m = meta.find(x => x.key === 'settings');
    return { settings: m ? m.value : {}, cars, txs };
  }
  // Atomic full replace: one transaction, all-or-nothing.
  const saveAll = s => run(['cars', 'txs', 'meta'], 'readwrite', t => {
    t.objectStore('cars').clear(); t.objectStore('txs').clear();
    s.cars.forEach(c => t.objectStore('cars').put(c)); s.txs.forEach(x => t.objectStore('txs').put(x));
    t.objectStore('meta').put({ key: 'settings', value: s.settings });
  });
  return { load, saveAll };
})();
