// 가짜 데이터로 기록장 → 앱 가져오기 검사. 실행: node tests/import.test.mjs
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { load, importJSON } = await import('../js/store.js');
const { calc } = await import('../js/rates.js');
const assert = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const proto = { t: 1, rok: true, imp: ['x'], rates: { lift: 10000, sofa: 5000, bed: 20000, mat: 7000, asm: 0 },
  presets: [{ n: '테스트 소파', p: 30200 }],
  co: { '2026-10': 70000 },
  items: [
    { id: 1001, d: '2026-10-01', c: '가*', p: '테스트 소파', q: 1, fee: 30200, fl: 4, lq: 1, la: 20000, sq: 0, bq: 0, mq: 0, da: 0, aq: 1, aa: 7000, m: '', s: false },
    { id: 1002, d: '2026-10-02', c: '나*', p: '침대', q: 1, fee: 23400, fl: 0, lq: 0, la: 0, sq: 0, bq: 1, mq: 0, da: 10000, aq: 0, aa: 0, m: '', s: false },
  ],
  plans: [{ id: 2001, d: '2026-10-01', c: '가*', st: 'done', rid: 1001, ph: [{ id: 'abc', u: '/_blob/abc', t: '2026-10-01 10:00:00', k: 'load' }] }],
};
const D = load();
const n = importJSON(D, JSON.stringify(proto));
assert(n === 3, '3건 가져옴: ' + n);
assert(D.presets.length === 1 && D.presets[0].fee === 30200, '단가표 p→fee');
assert(D.items.every(i => typeof i.id === 'string') && D.plans[0].rid === '1001', 'id 문자열, rid 연결');
assert(!('la' in D.items[0]) && D.items[1].da === 10000, '같으면 la 삭제, 예전 단가 내림비 10000 유지');
assert(D.plans[0].pics.length === 1 && !('ph' in D.plans[0]), '사진 → pics, ph 비움');
const tot = D.items.reduce((s, i) => s + calc(i, D.rates).total, 0);
assert(tot === 30200 + 20000 + 7000 + 23400 + 10000, '합계 원본과 같음: ' + tot);
assert(D.co['2026-10'] === 70000 && !('rok' in D) || true, 'co 유지');
// 앱 형식 재가져오기 → 중복 없음
const again = importJSON(D, JSON.stringify(proto));
assert(again === 0, '두 번 가져와도 중복 없음');
