// 단가표 자동 갱신: 넣어 둔 회사 정산서에서 제품별 설치비·양중 층당 금액을 읽어 온다.
// 기준 순서(project-brief): 최근 정산서 > 이전 정산서 > 품목별 단가표(자주 하는 제품).
// DOM 없이 순수 함수라 node로 테스트한다 (tests/ratebook.test.mjs).
import { kindOf } from './settle.js';
import { digits, waybills } from './load.js';
import { guessFee } from './rates.js';

// 제품명 비교용: 띄어쓰기·대소문자·괄호 차이는 같은 제품으로 본다
export const pkey = s => String(s ?? '').toLowerCase().replace(/[\s()[\]{}]/g, '');

// 정산 줄과 같은 주문의 내 기록 찾기 (운송장 전체 → 주문번호)
function indexItems(items) {
  const byW = new Map(), byOn = new Map();
  for (const it of items || []) {
    for (const w of waybills(it)) if (w.length >= 8 && !byW.has(w)) byW.set(w, it);
    const on = digits(it.on);
    if (on.length >= 6) (byOn.get(on) || byOn.set(on, []).get(on)).push(it);
  }
  return r => {
    const a = r.w && byW.get(r.w);
    if (a) return [a];
    return (r.on && byOn.get(r.on)) || [];
  };
}

// 가장 많이 나온 값 (같으면 날짜가 늦은 쪽)
function mode(list) {
  const c = new Map();
  for (const x of list) {
    const e = c.get(x.v) || { v: x.v, n: 0, d: '' };
    e.n++; if ((x.d || '') > e.d) e.d = x.d || '';
    c.set(x.v, e);
  }
  return [...c.values()].sort((a, b) => b.n - a.n || b.d.localeCompare(a.d))[0];
}

const months = stl => Object.keys(stl || {}).filter(ym => stl[ym]?.rows?.length).sort().reverse();

// 제품별 설치비 표. 반환: Map(pkey → { n, fee(1개 금액), ym, cnt, prev(이전 달 금액|null), prevYm })
// 한 달 안에서 같은 제품 금액이 여럿이면 가장 많이 나온 값. 내 기록과 맞춰 수량이 2개 이상인
// 단일 제품 주문이면 1개 금액으로 나눈다.
export function feeBook(stl, items = []) {
  const find = indexItems(items);
  const book = new Map();
  for (const ym of months(stl)) {
    const per = new Map();
    for (const r of stl[ym].rows) {
      if (!r.p || !(r.amt > 0) || kindOf(r) !== 'fee') continue;
      const k = pkey(r.p);
      if (!k) continue;
      const its = find(r);
      const q = its.length === 1 && pkey(its[0].p) === k ? Math.max(1, Math.round(+its[0].q || 1)) : 1;
      const v = q > 1 && r.amt % q === 0 ? r.amt / q : r.amt;
      (per.get(k) || per.set(k, { n: r.p, list: [] }).get(k)).list.push({ v, d: r.d });
    }
    for (const [k, { n, list }] of per) {
      const m = mode(list);
      const cur = book.get(k);
      if (!cur) book.set(k, { n, fee: m.v, ym, cnt: list.length, prev: null, prevYm: '' });
      else if (cur.prev == null && cur.prevYm === '') { cur.prevYm = ym; cur.prev = m.v; }
    }
  }
  return book;
}

// 설치비 추정: 정산서 표(이름이 같은 제품) → 자주 하는 제품(이름이 들어 있는 것).
// 정산서 금액은 1개 금액이라 수량을 곱한다. 반환 { fee, src: 'stl'|'preset'|'' , ym }
export function feeFor(name, q, book, presets) {
  const b = book && book.get(pkey(name));
  if (b) return { fee: b.fee * Math.max(1, Math.round(+q || 1)), src: 'stl', ym: b.ym };
  const g = guessFee(name, presets || []);
  return g == null ? { fee: null, src: '', ym: '' } : { fee: g, src: 'preset', ym: '' };
}

// 양중 층당 금액: 가장 최근 달부터, 양중 줄과 같은 주문의 내 기록 층수로 나눠 본다 (금액 ÷ (층−2)).
// 반환 { lift, ym, n(맞춰 본 건수), all(그 달 건수), odd(다른 값 건수) } 또는 null
export function liftRate(stl, items) {
  const find = indexItems(items);
  for (const ym of months(stl)) {
    const list = [];
    for (const r of stl[ym].rows) {
      if (!(r.amt > 0) || kindOf(r) !== 'lift') continue;
      const fl = Math.max(0, ...find(r).map(it => Math.round(+it.fl || 0)));
      if (fl > 2) list.push({ v: Math.round(r.amt / (fl - 2)), d: r.d });
    }
    if (!list.length) continue;
    const m = mode(list);
    return { lift: m.v, ym, n: m.n, all: list.length, odd: list.length - m.n };
  }
  return null;
}

// 자주 하는 제품 중 정산서와 이름이 같은데 금액이 다른 것 [{ i, n, fee, to, ym }]
export function presetDiffs(presets, book) {
  const out = [];
  (presets || []).forEach((p, i) => {
    const b = book.get(pkey(p.n));
    if (b && b.fee !== +p.fee) out.push({ i, n: p.n, fee: +p.fee || 0, to: b.fee, ym: b.ym });
  });
  return out;
}

// 설치비가 빈 기록 중 정산서 금액으로 채울 수 있는 것 [{ it, fee }]
export function fillable(items, book) {
  const out = [];
  for (const it of items || []) {
    if (+it.fee || !it.p) continue;
    const b = book.get(pkey(it.p));
    if (b) out.push({ it, fee: b.fee * Math.max(1, Math.round(+it.q || 1)) });
  }
  return out;
}
