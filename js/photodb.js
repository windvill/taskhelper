// 사진 저장: 휴대폰 안 IndexedDB (localStorage는 작아서 사진을 못 넣음). 6단계에서 Supabase Storage로 올릴 자리.
// 한 장: { id, pid(배송 예정 id), kind('load'|'site'), t(찍은 시각 ms), gps{lat,lng,acc}|null, name, blob }

const DB = 'fd-photos', ST = 'photos';
let dbP = null;

function open() {
  dbP ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore(ST, { keyPath: 'id' });
      s.createIndex('pid', 'pid');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { dbP = null; no(r.error); };
  });
  return dbP;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(ST, mode);
    const out = fn(t.objectStore(ST));
    t.oncomplete = () => ok(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => no(t.error);
    t.onabort = () => no(t.error || new Error('저장 공간이 부족할 수 있어요'));
  });
}

export const putPhoto = ph => tx('readwrite', s => { s.put(ph); return ph; });
export const getPhoto = id => tx('readonly', s => s.get(id));
export const delPhoto = id => tx('readwrite', s => { s.delete(id); return true; });

// 한 건의 사진 (찍은 순서)
export async function photosOf(pid) {
  const list = await tx('readonly', s => s.index('pid').getAll(pid));
  return (list || []).sort((a, b) => a.t - b.t);
}

// 건별 사진 수 { pid: n } — 사진 본문(blob)은 안 읽고 키만 센다
export async function photoCounts() {
  const pids = await tx('readonly', s => {
    const out = [];
    const r = s.index('pid').openKeyCursor();
    r.onsuccess = () => { const c = r.result; if (c) { out.push(c.key); c.continue(); } };
    return out;
  });
  const m = {};
  for (const k of pids) m[k] = (m[k] || 0) + 1;
  return { by: m, all: pids.length };
}

// 저장 공간: 앱이 쓰는 양 / 쓸 수 있는 양. 사진을 처음 저장할 때 "지우지 말아 달라"(persist) 요청.
export async function storageInfo() {
  try {
    const e = await navigator.storage?.estimate?.();
    const persisted = await navigator.storage?.persisted?.();
    return { used: e?.usage || 0, quota: e?.quota || 0, persisted: !!persisted };
  } catch { return { used: 0, quota: 0, persisted: false }; }
}
export async function askPersist() {
  try { if (!(await navigator.storage?.persisted?.())) return await navigator.storage?.persist?.(); } catch {}
  return false;
}

// 전부 (동기화용). blob은 IndexedDB 안의 참조라 읽기 전엔 무겁지 않다.
export const allPhotos = () => tx('readonly', s => s.getAll());
