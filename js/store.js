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

// 프로토타입(아티팩트)에서 내보낸 JSON도 그대로 받는다. 같은 id는 덮어쓰지 않고 건너뛴다.
export function importJSON(D, text) {
  const src = JSON.parse(text);
  let added = 0;
  for (const k of ['items', 'plans']) {
    const have = new Set(D[k].map(x => x.id));
    for (const x of src[k] || []) if (x && x.id && !have.has(x.id)) { D[k].push(x); added++; }
  }
  if (src.rates) D.rates = { ...D.rates, ...src.rates };
  if (Array.isArray(src.presets) && src.presets.length) D.presets = src.presets;
  if (src.co) D.co = { ...src.co, ...D.co };
  if (src.prefs) D.prefs = { ...src.prefs, ...D.prefs };
  return added;
}

export function exportJSON(D) {
  return JSON.stringify(D, null, 1);
}
