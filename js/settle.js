// 정산 대조: 회사 정산서(쿠팡 형식: Date, loginid, 구분, Ordernumber, Invoicenumber, 상품명, 단가코드, 비용)를
// 내 배송 기록과 주문번호·운송장번호로 맞춰 본다. DOM 없이 순수 함수라 node로 테스트한다.
// 찾는 것: 정산서에 빠진 배송 건 · 양중/내림 누락 · 설치비(단가) 차이 · 정산서에만 있는 건.
import { digits, waybills } from './load.js';

const H = {
  d: ['date', '날짜', '일자', '배송일', '완료일'],
  lid: ['loginid', 'login', '아이디', '계정'],
  k: ['구분', 'type', '유형'],
  on: ['ordernumber', 'orderno', 'orderid', '주문번호'],
  w: ['invoicenumber', 'invoiceno', 'invoice', '운송장', '송장'],
  p: ['상품명', '제품명', 'product', 'item'],
  code: ['단가코드', 'code'],
  amt: ['비용', '금액', 'cost', 'amount', 'fee'],
};
const norm = s => String(s ?? '').toLowerCase().replace(/[\s_\-.()]/g, '');

// 머리줄 찾기: 위에서 20줄 안, 금액 칸 + 주문번호나 운송장 칸이 있는 줄
export function findHeader(table) {
  for (let r = 0; r < Math.min(20, table.length); r++) {
    const map = {};
    (table[r] || []).forEach((cell, c) => {
      const h = norm(cell);
      if (!h) return;
      for (const [k, al] of Object.entries(H)) if (map[k] == null && al.some(a => h.includes(a))) { map[k] = c; break; }
    });
    if (map.amt != null && (map.on != null || map.w != null)) return { row: r, map };
  }
  return null;
}

// 날짜: 엑셀 일련번호(45992) 또는 2026-12-01 / 2026.12.1 / 20261201 / 12/01/2026
export function toDate(v) {
  const s = String(v ?? '').trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5);
    return d.toISOString().slice(0, 10);
  }
  let m = /^(\d{4})[-./년\s]*(\d{1,2})[-./월\s]*(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return '';
}

export function toAmt(v) {
  let s = String(v ?? '').replace(/[,원\s₩]/g, '');
  const neg = /^\(.*\)$/.test(s);
  s = s.replace(/[()]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(+s) * (neg ? -1 : 1);
}

// 줄 종류: fee(설치비) / lift(양중) / down(내림) / asm(조립) / etc(차감·보상 등 — 대조에서 뺌)
// 구분·단가코드를 먼저 보고, 거기 없으면 상품명에서 양중·내림만 본다 ("조립식 선반" 같은 이름 때문에)
export function kindOf(r) {
  const tag = `${r.k || ''} ${r.code || ''}`;
  if (/차감|공제|패널티|페널티|벌금|보상|클레임|조정/.test(tag)) return 'etc';
  if (/양중/.test(tag)) return 'lift';
  if (/내림/.test(tag)) return 'down';
  if (/조립/.test(tag)) return 'asm';
  if (/양중/.test(r.p || '')) return 'lift';
  if (/내림/.test(r.p || '')) return 'down';
  return 'fee';
}

// 표 → 정산 줄 목록 [{ d, lid, k, on, w, p, code, amt }]. 합계 줄·금액 없는 줄은 뺀다.
export function parseRows(tables) {
  for (const t of tables) {
    const h = findHeader(t);
    if (!h) continue;
    const g = (row, k) => (h.map[k] == null ? '' : String(row[h.map[k]] ?? '').trim());
    const rows = [];
    for (const row of t.slice(h.row + 1)) {
      if (!row || !row.length) continue;
      const amt = toAmt(g(row, 'amt'));
      if (amt == null) continue;
      if (row.some(c => /^(총\s*)?(합\s*계|소\s*계|total)$/i.test(String(c ?? '').trim()))) continue;
      rows.push({ d: toDate(g(row, 'd')), lid: g(row, 'lid'), k: g(row, 'k'), on: digits(g(row, 'on')), w: digits(g(row, 'w')), p: g(row, 'p'), code: g(row, 'code'), amt });
    }
    return { rows, cols: Object.keys(h.map) };
  }
  return null;
}

// 가장 많이 나온 달 (파일을 어느 달 정산으로 저장할지)
export function mainMonth(rows) {
  const c = {};
  for (const r of rows) if (r.d) c[r.d.slice(0, 7)] = (c[r.d.slice(0, 7)] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

const zero = () => ({ fee: 0, lift: 0, down: 0, asm: 0, etc: 0, total: 0 });

// 대조. items: 이 달 내 기록, all: 전체 기록(다른 달 건 찾기), rows: 정산 줄, calc: 기록 → {fee, la, da, aa}
export function reconcile(items, all, rows, calc) {
  // 내 기록을 주문 단위로 묶기 (한 주문에 제품 여러 개면 합쳐서 비교)
  const groups = [];
  const byOn = new Map(), byW = new Map(), short = [];
  const gOf = new Map();
  const addItem = (it, month) => {
    const on = digits(it.on);
    let g = on.length >= 6 ? byOn.get(on) : null;
    if (g && g.month !== month) g = null; // 다른 달 기록은 이 달 묶음에 섞지 않는다
    if (!g) {
      const fresh = !(on.length >= 6 && byOn.has(on));
      g = { key: on.length >= 6 ? on : 'i:' + it.id, items: [], rows: [], month, mine: zero(), co: zero(), issues: [] };
      groups.push(g);
      if (fresh && on.length >= 6) byOn.set(on, g);
    }
    g.items.push(it); gOf.set(it.id, g);
    for (const w of waybills(it)) {
      if (w.length >= 8) { if (!byW.has(w)) byW.set(w, g); }
      else short.push({ w, d: it.d, g });
    }
  };
  const ids = new Set(items.map(i => i.id));
  for (const it of items) addItem(it, true);
  for (const it of all) if (!ids.has(it.id)) addItem(it, false);

  const extra = new Map(); // 정산서에만 있는 줄 (주문·운송장으로 묶음)
  const loose = [];        // 주문·운송장 둘 다 없는 줄 (보너스·차감 등)
  const tot = { ...zero(), byLid: {} };
  for (const r of rows) {
    const k = kindOf(r);
    tot[k] += r.amt; tot.total += r.amt;
    if (r.lid) tot.byLid[r.lid] = (tot.byLid[r.lid] || 0) + r.amt;
    if (!r.on && !r.w) { loose.push(r); continue; }
    let g = (r.w && byW.get(r.w)) || (r.on && byOn.get(r.on));
    if (!g && r.w) {
      // 손으로 끝 4자리만 적어 둔 운송장 — 같은 날짜에 하나만 맞을 때
      const c = short.filter(s => r.w.endsWith(s.w) && (!r.d || !s.d || r.d === s.d));
      if (new Set(c.map(s => s.g)).size === 1) g = c[0].g;
    }
    if (g) { g.rows.push(r); g.co[k] += r.amt; g.co.total += r.amt; continue; }
    const key = r.on || r.w;
    if (!extra.has(key)) extra.set(key, { key, rows: [], co: zero() });
    const x = extra.get(key); x.rows.push(r); x.co[k] += r.amt; x.co.total += r.amt;
  }

  const ok = [], diff = [], missing = [], other = [];
  for (const g of groups) {
    for (const it of g.items) {
      const c = calc(it);
      g.mine.fee += c.fee; g.mine.lift += c.la; g.mine.down += c.da; g.mine.asm += c.aa;
      g.mine.total += c.fee + c.la + c.da + c.aa;
    }
    if (!g.month) { if (g.rows.length) other.push(g); continue; }
    if (!g.rows.length) { missing.push(g); continue; }
    for (const k of ['fee', 'lift', 'down', 'asm']) {
      if (g.mine[k] !== g.co[k]) g.issues.push({ k, mine: g.mine[k], co: g.co[k], gone: g.mine[k] > 0 && g.co[k] === 0 });
    }
    (g.issues.length ? diff : ok).push(g);
  }
  const extras = [...extra.values()];
  const sumMine = items.reduce((s, it) => { const c = calc(it); return s + c.fee + c.la + c.da + c.aa; }, 0);
  return {
    ok, diff, missing, other, extras, loose, tot, sumMine,
    count: {
      ok: ok.length, missing: missing.length, extra: extras.length, other: other.length,
      lift: diff.filter(g => g.issues.some(i => i.k === 'lift')).length,
      down: diff.filter(g => g.issues.some(i => i.k === 'down')).length,
      price: diff.filter(g => g.issues.some(i => i.k === 'fee' || i.k === 'asm')).length,
    },
  };
}

const KN = { fee: '설치비', lift: '양중', down: '내림', asm: '조립' };
export const kindName = k => KN[k] || k;

// 회사에 문의할 때 붙여넣을 글 (고객 이름·주소는 넣지 않음 — 주문번호·운송장·제품만)
export function issueText(ym, res, won) {
  const L = [`${ym} 정산 확인 요청`];
  const id = g => {
    const it = g.items[0];
    return `${it.d || ''} 주문 ${digits(it.on) || '-'} 운송장 ${waybills(it).join(',') || '-'} ${g.items.map(i => i.p).filter(Boolean).join('+')}`.trim();
  };
  if (res.missing.length) {
    L.push('', `■ 정산서에 없는 배송 ${res.missing.length}건`);
    for (const g of res.missing) L.push(`- ${id(g)} (${won(g.mine.total)})`);
  }
  const gone = res.diff.filter(g => g.issues.some(i => i.gone));
  if (gone.length) {
    L.push('', `■ 빠진 항목 ${gone.length}건`);
    for (const g of gone) L.push(`- ${id(g)}: ${g.issues.filter(i => i.gone).map(i => `${kindName(i.k)} ${won(i.mine)} 없음`).join(', ')}`);
  }
  const less = res.diff.filter(g => g.issues.some(i => !i.gone && i.co < i.mine));
  if (less.length) {
    L.push('', `■ 금액이 적은 건 ${less.length}건`);
    for (const g of less) L.push(`- ${id(g)}: ${g.issues.filter(i => !i.gone && i.co < i.mine).map(i => `${kindName(i.k)} 정산 ${won(i.co)} / 기준 ${won(i.mine)}`).join(', ')}`);
  }
  return L.length > 1 ? L.join('\n') : `${ym} 정산: 빠진 건 없음`;
}
