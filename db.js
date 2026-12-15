// Stockage local IndexedDB + fusion (utilisée par la sync et l'import).
const open = () => new Promise((ok, ko) => {
  const r = indexedDB.open('tvchaud', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
const tx = async (mode, f) => {
  const d = await open();
  return new Promise((ok, ko) => {
    const t = d.transaction('items', mode);
    const out = f(t.objectStore('items'));
    t.oncomplete = () => ok(out && out.result);
    t.onerror = () => ko(t.error);
  });
};

// Prévient l'app qu'une donnée a changé (sert à déclencher la sauvegarde automatique).
let onChange = () => {};
export const setOnChange = f => { onChange = f; };

// Tout, y compris les éléments supprimés (tombstones) pour que la sync les propage.
export const allRaw = () => tx('readonly', s => s.getAll());
export const all = async () => (await allRaw()).filter(i => !i.deleted);
export const put = async i => { await tx('readwrite', s => s.put({ ...i, updatedAt: Date.now() })); onChange(); };
export const remove = i => put({ id: i.id, deleted: true });
export const putMany = async list => { await tx('readwrite', s => list.forEach(i => s.put(i))); onChange(); };

// Le plus récent (updatedAt) gagne, élément par élément.
export const merge = (a, b) => {
  const m = new Map();
  for (const i of [...a, ...b]) {
    const o = m.get(i.id);
    if (!o || (i.updatedAt || 0) > (o.updatedAt || 0)) m.set(i.id, i);
  }
  return [...m.values()];
};
