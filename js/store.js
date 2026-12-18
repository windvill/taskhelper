// 저장소: 휴대폰 안(localStorage)에 저장. 3단계에서 Supabase로 바꿀 자리.
import { DEFAULT_RATES, DEFAULT_PRESETS } from './rates.js';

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

// 앱에서 내보낸 JSON과 기록장(아티팩트) 데이터 둘 다 받는다. 같은 id는 덮어쓰지 않고 건너뛴다.
export function importJSON(D, text) {
  let src = typeof text === 'string' ? JSON.parse(text) : text;
  if (isProto(src)) src = fromProto(src);
  let added = 0;
  for (const k of ['items', 'plans']) {
    const have = new Set(D[k].map(x => x.id));
    for (const x of src[k] || []) if (x && x.id && !have.has(x.id)) { D[k].push(x); added++; }
  }
  if (src.rates) D.rates = { ...D.rates, ...src.rates };
  if (Array.isArray(src.presets) && src.presets.length) D.presets = src.presets;
  if (src.co) D.co = { ...src.co, ...D.co };
  if (src.stl) D.stl = { ...src.stl, ...D.stl };
  if (src.prefs) D.prefs = { ...src.prefs, ...D.prefs };
  return added;
}

export function exportJSON(D) {
  return JSON.stringify(D, null, 1);
}
