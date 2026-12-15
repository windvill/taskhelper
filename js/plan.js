// 배송 예정·달력 계산 (기록장에서 옮겨 온 규칙). DOM 없이 순수 함수라 node로 테스트한다.

// 같은 집 묶기: 이름+주소에서 공백·괄호·점 등을 빼고 비교. 이름·주소가 둘 다 없으면 묶지 않는다.
export const nz = s => String(s || '').replace(/[\s()[\]·.,\-_/]/g, '').toLowerCase();
export const groupKey = p => (p.c || p.a) ? nz(p.c) + '|' + nz(p.a) : '#' + p.id;

// 상차된 박스 수. 기록장 데이터는 lb 없이 ld(상차 완료)만 있을 수 있다.
export const boxes = p => Math.max(1, +p.bxn || 1);
export const loaded = p => (p.lb != null && p.lb !== '' ? Math.min(+p.lb || 0, boxes(p)) : p.ld ? boxes(p) : 0);

// 배송 시간 → 분 (정렬용). "9:30-10:30", "9시30-10시", "1시 이후"(→ 13시), 없으면 맨 뒤.
export function tmin(s) {
  const m = String(s || '').match(/(\d{1,2})(?:\s*[:시]\s*(\d{1,2}))?/);
  if (!m) return 9999;
  let h = +m[1];
  if (h < 7) h += 12;
  return h * 60 + (+m[2] || 0);
}

// 시간순으로 o(순서) 다시 매기기. 시간이 같거나 없으면 원래 순서 유지.
export function sortByTime(list) {
  const s = list.slice().sort((a, b) => tmin(a.t) - tmin(b.t) || (a.o ?? 0) - (b.o ?? 0));
  s.forEach((p, i) => { p.o = i; });
  return s;
}

// 그날 요약: n곳 m건, 완료·미배송·전화안됨, 상차 x/y, 진행률
export function daySummary(list) {
  const homes = new Set(list.map(groupKey)).size;
  const done = list.filter(p => p.st === 'done').length;
  const skip = list.filter(p => p.st === 'skip').length;
  const noCall = list.filter(p => (p.cs || '').split(' ').includes('no') && p.st !== 'done').length;
  const live = list.filter(p => p.st !== 'skip');
  const boxAll = live.reduce((a, p) => a + boxes(p), 0);
  const boxIn = live.reduce((a, p) => a + loaded(p), 0);
  const pct = list.length ? Math.round(done / Math.max(1, list.length - skip) * 100) : 0;
  return { n: list.length, homes, done, skip, noCall, boxAll, boxIn, pct };
}

// 연락 상태 누르기: 통화완료와 전화안됨은 같이 켜지지 않는다.
const CS_ORDER = ['ok', 'no', 'msg', 'pre', 'emp'];
export function toggleCs(cs, k) {
  const s = new Set(String(cs || '').split(' ').filter(Boolean));
  if (s.has(k)) s.delete(k);
  else { s.add(k); if (k === 'ok') s.delete('no'); if (k === 'no') s.delete('ok'); }
  return CS_ORDER.filter(v => s.has(v)).join(' ');
}

// 달력 한 달: 날짜별 완료 건수·금액, 남은 예정, 미배송
export function monthCal(ym, items, plans, total) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const days = new Date(y, m, 0).getDate();
  const cells = [];
  for (let d = 1; d <= days; d++) {
    const k = `${ym}-${String(d).padStart(2, '0')}`;
    const its = items.filter(i => i.d === k);
    const ps = plans.filter(p => p.d === k);
    cells.push({
      k, d, wd: (first + d - 1) % 7,
      n: its.length, amt: its.reduce((a, i) => a + total(i), 0),
      todo: ps.filter(p => p.st === 'todo' || !p.st).length,
      skip: ps.filter(p => p.st === 'skip').length,
    });
  }
  const max = Math.max(1, ...cells.map(c => c.amt));
  return { first, cells, max };
}

// 엑셀 붙여넣기용 (탭 구분). 기록장과 같은 열 순서.
export const SHEET_HEAD = ['날짜', '시간', '운송장번호', '주문번호', '고객', '주소', '제품', '수량', '설치용역비', '층', '양중', '양중비', '쇼파', '침대', '매트리스', '내림비', '조립 수량', '조립비', '합계', '메모'];
export function sheetRows(items, calc) {
  return items.map(i => {
    const c = calc(i);
    return [i.d, i.t, i.w, i.on, i.c, i.a, i.p, i.q, c.fee, i.fl, i.lq, c.la, i.sq, i.bq, i.mq, c.da, i.aq, c.aa, c.total, i.m]
      .map(v => String(v ?? '').replace(/[\t\n]/g, ' ')).join('\t');
  });
}
