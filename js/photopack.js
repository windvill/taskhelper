// 기록장(아티팩트) 사진 옮기기.
// 기록장 [단가 설정] → "앱으로 옮기기 파일 받기"가 기록장 데이터에 사진 본문을 붙여 한 파일(JSON)로 준다:
//   { ...기록장 데이터, fdPhotos: [{ pid(예정 id), id, t('YYYY-MM-DD HH:MM:SS'), k('load'|'site'), mime, b64 }] }
// 앱 [설정] → 가져오기가 기록·예정은 원래대로 넣고, 사진은 휴대폰 사진 저장소(IndexedDB)에 그 건으로 넣는다.
// (사진에는 기록장에서 찍을 때 넣은 도장이 이미 들어 있어 그대로 쓴다. GPS 값은 따로 없음)
import { photoName } from './photo.js';

export const PACK_KEY = 'fdPhotos';

// 가져온 JSON에서 사진 묶음을 떼어 낸다 (원본은 안 바꿈)
export function splitPack(src) {
  if (!src || typeof src !== 'object' || !Array.isArray(src[PACK_KEY])) return { data: src, photos: [] };
  const { [PACK_KEY]: photos, ...data } = src;
  return { data, photos };
}

// 'YYYY-MM-DD HH:MM:SS' (기록장 시각, 휴대폰 현지 시각) → ms
export function protoTime(t) {
  if (typeof t === 'number') return t;
  const m = String(t || '').match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/);
  if (!m) return NaN;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
}

const MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const b64of = s => String(s || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');

// 사진 묶음 → 앱 사진 목록 (본문은 아직 글자). plans: 가져오기 뒤 앱의 예정 목록, have: 이미 앱에 있는 사진 id Set
// 같은 사진을 두 번 가져와도 겹치지 않게 id는 'kr-' + 기록장 사진 id.
export function packToPhotos(photos, plans, have = new Set()) {
  const byId = new Map((plans || []).map(p => [String(p.id), p]));
  const out = [], seen = new Set();
  let noPlan = 0, bad = 0, dup = 0;
  for (const x of photos || []) {
    const b64 = b64of(x?.b64);
    const t = protoTime(x?.t);
    if (!x || x.id == null || !b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) { bad++; continue; }
    const id = 'kr-' + x.id;
    if (have.has(id) || seen.has(id)) { dup++; continue; }
    const plan = byId.get(String(x.pid));
    if (!plan) { noPlan++; continue; }
    seen.add(id);
    const kind = x.k === 'load' ? 'load' : 'site';
    const when = Number.isFinite(t) ? t : Date.now();
    out.push({ id, pid: plan.id, kind, t: when, gps: null, from: 'kirokjang',
      mime: MIMES.includes(x.mime) ? x.mime : 'image/jpeg', b64 });
  }
  // 같은 건 같은 초 사진은 이름 뒤에 번호
  const cnt = {};
  for (const ph of out) {
    const plan = byId.get(String(ph.pid));
    const base = photoName({ t: ph.t, kind: ph.kind, w: plan.w });
    cnt[base] = (cnt[base] || 0) + 1;
    ph.name = cnt[base] > 1 ? photoName({ t: ph.t, kind: ph.kind, w: plan.w }, cnt[base]) : base;
  }
  return { list: out, noPlan, bad, dup };
}

export function b64ToBytes(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
