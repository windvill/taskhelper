// 두 휴대폰 동기화 계산. 서버 없이 순수 함수라 node로 테스트한다.
// 방식: 마지막으로 서버와 맞춘 모습(snap)을 기억해 두고, 지금 데이터와 달라진 건만 올린다.
// 받을 때는 서버에서 바뀐 줄로 덮어쓴다. 단, 아직 못 올린 내 수정이 있는 건은 건드리지 않는다(다음에 올려서 이김).
// 같은 건을 두 폰에서 고치면 나중에 올린 쪽이 남는다.

// 키 순서와 상관없이 같은 내용이면 같은 글자 (Postgres jsonb는 키 순서를 바꾼다)
export function stable(v) {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}

const LISTS = { plan: 'plans', item: 'items' };
export const META_KEYS = ['rates', 'presets', 'co', 'prefs', 'stl'];
export const keyOf = (kind, id) => kind + ':' + id;

// 지금 데이터 → { 'plan:id': {kind,id,data} ... , 'meta:main': ... }
export function localRecs(D) {
  const m = new Map();
  for (const [kind, list] of Object.entries(LISTS)) {
    for (const x of D[list] || []) if (x && x.id != null && x.id !== '') m.set(keyOf(kind, x.id), { kind, id: String(x.id), data: x });
  }
  const meta = {};
  for (const k of META_KEYS) if (D[k] !== undefined) meta[k] = D[k];
  m.set(keyOf('meta', 'main'), { kind: 'meta', id: 'main', data: meta });
  return m;
}

// 올릴 것: 새로 생기거나 바뀐 것(ups), 지워진 것(dels)
export function diff(D, snap) {
  const ups = [], dels = [];
  const cur = localRecs(D);
  for (const [k, r] of cur) if (snap[k] !== stable(r.data)) ups.push(r);
  for (const k of Object.keys(snap)) {
    const [kind, ...rest] = k.split(':');
    if (LISTS[kind] && !cur.has(k)) dels.push({ kind, id: rest.join(':') });
  }
  return { ups, dels };
}

// 올리기가 끝난 것들을 snap에 반영
export function markPushed(snap, ups, dels) {
  for (const r of ups) snap[keyOf(r.kind, r.id)] = stable(r.data);
  for (const r of dels) delete snap[keyOf(r.kind, r.id)];
}

// 서버에서 받은 줄들을 지금 데이터에 넣기. rows: [{kind,id,data,deleted}]
// first=true(이 휴대폰 첫 동기화)면 서버가 이긴다.
// 돌려주는 것: { changed: 바뀐 건 수, photos: 사진 줄들(따로 처리) }
export function applyRows(D, rows, snap, { first = false } = {}) {
  let changed = 0;
  const photos = [];
  const cur = localRecs(D);
  for (const row of rows) {
    if (row.kind === 'photo') { photos.push(row); continue; }
    const k = keyOf(row.kind, row.id);
    const mine = cur.get(k);
    const dirty = !first && mine && snap[k] !== undefined && snap[k] !== stable(mine.data);
    // 서버에 이미 있는 id를 내가 새로 만든 경우(같은 기록장 파일을 두 폰에 가져옴 등)는 서버가 이긴다
    if (dirty) continue;
    if (row.kind === 'meta') {
      if (row.deleted || !row.data) continue;
      if (!mine || stable(mine.data) !== stable(row.data)) changed++;
      for (const f of META_KEYS) if (row.data[f] !== undefined) D[f] = row.data[f];
      snap[k] = stable(row.data);
      continue;
    }
    const list = LISTS[row.kind];
    if (!list) continue;
    const i = D[list].findIndex(x => String(x.id) === String(row.id));
    if (row.deleted) {
      if (i >= 0) { D[list].splice(i, 1); changed++; }
      delete snap[k];
    } else {
      const s = stable(row.data);
      if (i >= 0) { if (stable(D[list][i]) !== s) { D[list][i] = row.data; changed++; } }
      else { D[list].push(row.data); changed++; }
      snap[k] = s;
    }
  }
  return { changed, photos };
}

// 받은 줄 중 가장 늦은 서버 시각 (다음엔 그 뒤만 받는다)
export const lastStamp = (rows, prev = '') => rows.reduce((a, r) => (r.updated_at && r.updated_at > a ? r.updated_at : a), prev || '');
