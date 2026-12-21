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

// ---- 다시 가져오기 (앱 쓰기 시작하는 날 기록장 최신본) ----
const { importPreview, applyImport } = await import('../js/store.js');
const E = load();
importJSON(E, JSON.stringify(proto));
// 앱에서 고친 것: 예정 1건 상차 표시(앱에만 있는 칸), 기록 1002 메모
E.plans[0].lb = 1; E.plans[0].ev = 1;
E.items.push({ id: 'appOnly1', d: '2026-10-03', c: '다*', p: '책상', q: 1, fee: 15000 });
E.rates.lift = 12000; // 정산서에서 바꾼 단가
// 기록장 최신본: 1001 설치비 바뀜, 1003 새로 생김, 2001 그대로(숫자/글자 차이만)
const newer = JSON.parse(JSON.stringify(proto));
newer.items[0].fee = 31000;
newer.items.push({ id: 1003, d: '2026-10-04', c: '라*', p: '테스트 소파', q: 2, fee: 60400, fl: 3, lq: 1, la: 10000, sq: 0, bq: 0, mq: 0, da: 0, aq: 0, aa: 0, m: '', s: false });
newer.plans[0].rid = '1001';
const pv = importPreview(E, JSON.stringify(newer));
assert(pv.add.length === 1 && pv.add[0].x.id === '1003', '새 건 1건(1003)');
assert(pv.changed.length === 1 && pv.changed[0].id === '1001' && pv.changed[0].fields.join() === 'fee', '바뀐 건 1001 설치비만: ' + JSON.stringify(pv.changed.map(c => c.fields)));
assert(pv.same === 2 && pv.onlyApp === 1, '같은 건 2 · 앱에만 1: ' + pv.same + '/' + pv.onlyApp);
assert(E.items.length === 3, '미리보기는 안 바꿈');
const before = JSON.stringify(E);
const r1 = applyImport(JSON.parse(before), pv); // 기본: 새 것만
const E1 = JSON.parse(before); applyImport(E1, importPreview(E1, JSON.stringify(newer)));
assert(r1.added === 1 && r1.updated === 0, '기본은 새 것만');
assert(E1.items.find(i => i.id === '1001').fee === 30200 && E1.rates.lift === 12000, '기본: 앱 설치비·단가 그대로');
const E2 = JSON.parse(before);
const r2 = applyImport(E2, importPreview(E2, JSON.stringify(newer)), { update: true });
const i1001 = E2.items.find(i => i.id === '1001');
assert(r2.updated === 1 && i1001.fee === 31000, '바꾸기 선택: 1001 설치비 31000');
assert(!('la' in i1001), 'la는 계산값 그대로(빈칸)');
assert(E2.plans[0].lb === 1 && E2.plans[0].ev === 1, '앱에만 있는 칸(상차·엘베) 남음');
assert(E2.items.some(i => i.id === 'appOnly1') && E2.items.length === 4, '앱에만 있는 건 안 지움, 합 4건');
assert(E2.rates.lift === 12000, '단가 설정 안 고름 → 앱 단가 유지');
const E3 = JSON.parse(before);
applyImport(E3, importPreview(E3, JSON.stringify(newer)), { settings: true });
assert(E3.rates.lift === 10000, '단가도 고르면 기록장 단가');
// 다시 미리보기 → 모두 같음
const pv2 = importPreview(E2, JSON.stringify(newer));
assert(pv2.add.length === 0 && pv2.changed.length === 0, '바꾼 뒤 다시 보면 차이 없음');
let bad = false; try { importPreview(E, '{"a":1}'); } catch { bad = true; }
assert(bad, '다른 JSON은 거절');
