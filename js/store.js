// 저장소: 휴대폰 안(localStorage)에 저장. 3단계에서 Supabase로 바꿀 자리.
import { DEFAULT_RATES, DEFAULT_PRESETS } from './rates.js';
import { stable } from './sync.js';
import { splitPack } from './photopack.js';

const KEY = 'fd-app-v1';

const empty = () => ({
  t: 0,
  rates: { ...DEFAULT_RATES },
  presets: DEFAULT_PRESETS.map(p => ({ ...p })),
  items: [],   // 배송 기록 (정산 단위)
  plans: [],   // 배송 예정
  co: {},      // 월별 회사 정산서 금액 { 'YYYY-MM': 금액 }
  stl: {},     // 월별 회사 정산서 줄 { 'YYYY-MM': { name, at, rows: [{ d, lid, k, on, w, p, code, amt }] } }
  prefs: {},   // 현장 설정 { nav: 'kakao'|'tmap'|'naver', sms: 문자 틀 }
});

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    return { ...empty(), ...JSON.parse(raw) };
  } catch {
    return empty();
  }
}

export function save(D) {
  D.t = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { console.error(e); }
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// 기록장(아티팩트) 데이터 → 앱 형식.
// 다른 점: id가 숫자(→ 문자열), 단가표 금액 칸 p(→ fee), 예정의 ph가 사진 목록(→ pics, 앱의 ph는 전화번호),
// 기록의 양중비·내림비(la·da)는 저장된 금액(→ 지금 단가로 계산한 값과 같으면 지우고, 다르면 그 금액을 남긴다).
export function fromProto(src, rates = src.rates || {}) {
  const out = { ...src };
  const sid = v => (v == null || v === '' ? v : String(v));
  if (Array.isArray(src.presets)) out.presets = src.presets.map(p => ({ n: p.n, fee: p.fee ?? (Number(p.p) || 0) }));
  const R = { lift: 0, sofa: 0, bed: 0, mat: 0, ...rates };
  const n = v => Number(v) || 0;
  out.items = (src.items || []).map(x => {
    const it = { ...x, id: sid(x.id) };
    delete it.s;
    const la = n(x.lq) ? Math.max(0, n(x.fl) - 2) * n(R.lift) : 0;
    const da = n(x.sq) * n(R.sofa) + n(x.bq) * n(R.bed) + n(x.mq) * n(R.mat);
    if (n(x.la) === la) delete it.la; else it.la = n(x.la);
    if (n(x.da) === da) delete it.da; else it.da = n(x.da);
    return it;
  });
  out.plans = (src.plans || []).map(x => {
    const p = { ...x, id: sid(x.id), rid: sid(x.rid) };
    if (Array.isArray(x.ph)) { p.pics = x.ph; delete p.ph; }
    return p;
  });
  delete out.rok; delete out.imp;
  return out;
}

const isProto = src => (src.presets || []).some(p => p && p.p != null && p.fee == null)
  || [...(src.items || []), ...(src.plans || [])].some(x => typeof x?.id === 'number' || Array.isArray(x?.ph));

// 비교용: 키 순서·빈 값(undefined/null/'') 차이는 같은 것으로 본다
// 숫자 3과 글자 '3'도 같게 (입력 칸에서 고치면 글자가 됨), 빈칸과 0도 같게 (수량·금액 칸)
const norm = v => (v === undefined || v === null || v === '' || v === 0 || v === '0' || v === false ? '' : typeof v === 'object' ? stable(v) : String(v));
// 같은 id 건에서 기록장 쪽 값이 앱과 다른 칸. 앱에만 있는 칸(상차·엘베 등)은 비교 안 함.
// 기록의 la·da는 fromProto가 "지금 단가와 같으면" 지우므로 둘 다 본다.
function diffFields(cur, src, kind) {
  const keys = new Set(Object.keys(src));
  if (kind === 'items') { keys.add('la'); keys.add('da'); }
  keys.delete('id');
  return [...keys].filter(k => norm(cur[k]) !== norm(src[k]));
}

// 가져오기 미리보기 (아무것도 안 바꿈).
// add: 앱에 없는 건 / changed: 같은 id인데 기록장 쪽 내용이 다른 건 / same: 같은 건 / onlyApp: 앱에만 있는 건(그대로 둠, 안 지움)
export function importPreview(D, text) {
  let src = typeof text === 'string' ? JSON.parse(text) : text;
  // 기록장 "앱으로 옮기기" 파일엔 사진 본문(fdPhotos)이 붙어 있다 → 떼어 두고 사진은 따로 넣음
  const { data, photos } = splitPack(src);
  src = data;
  if (!src || typeof src !== 'object' || (!Array.isArray(src.items) && !Array.isArray(src.plans))) throw new Error('형식이 아님');
  const proto = isProto(src);
  if (proto) src = fromProto(src);
  const pv = { src, proto, photos, add: [], changed: [], same: 0, onlyApp: 0 };
  for (const kind of ['items', 'plans']) {
    const have = new Map(D[kind].map(x => [String(x.id), x]));
    const seen = new Set();
    for (const x of src[kind] || []) {
      if (!x || x.id == null || x.id === '') continue;
      const id = String(x.id); seen.add(id);
      const cur = have.get(id);
      if (!cur) { pv.add.push({ kind, x }); continue; }
      const fields = diffFields(cur, x, kind);
      if (fields.length) pv.changed.push({ kind, id, cur, x, fields });
      else pv.same++;
    }
    for (const id of have.keys()) if (!seen.has(id)) pv.onlyApp++;
  }
  return pv;
}

// 미리보기대로 넣기. update=true면 다른 건을 기록장 내용으로 바꿈(앱에만 있는 칸은 남김).
// settings=true면 단가표·자주 하는 제품도 기록장 것으로. 지우는 건 없음.
export function applyImport(D, pv, { update = false, settings = false } = {}) {
  const { src } = pv;
  let added = 0, updated = 0;
  for (const { kind, x } of pv.add) { D[kind].push(x); added++; }
  if (update) {
    for (const c of pv.changed) {
      const i = D[c.kind].findIndex(y => String(y.id) === c.id);
      if (i < 0) continue;
      const next = { ...D[c.kind][i], ...c.x };
      // 기록장 쪽에서 빠진 la·da(=지금 단가로 계산)는 앱에서도 지운다
      if (c.kind === 'items') for (const k of ['la', 'da']) if (!(k in c.x)) delete next[k];
      D[c.kind][i] = next; updated++;
    }
  }
  if (settings) {
    if (src.rates) D.rates = { ...D.rates, ...src.rates };
    if (Array.isArray(src.presets) && src.presets.length) D.presets = src.presets;
  }
  if (src.co) D.co = { ...src.co, ...D.co };
  if (src.stl) D.stl = { ...src.stl, ...D.stl };
  if (src.prefs) D.prefs = { ...src.prefs, ...D.prefs };
  return { added, updated };
}

// 앱에서 내보낸 JSON과 기록장(아티팩트) 데이터 둘 다 받는다. 같은 id는 덮어쓰지 않고 건너뛴다.
export function importJSON(D, text) {
  return applyImport(D, importPreview(D, text), { settings: true }).added;
}

export function exportJSON(D) {
  return JSON.stringify(D, null, 1);
}
