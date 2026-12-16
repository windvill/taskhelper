// 상차 바코드 매칭 검사 (가짜 데이터). 실행: node tests/load.test.mjs
import { digits, waybills, matchCode, scanBox, notLoaded } from '../js/load.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const P = () => [
  { id: 'a', w: '1111-2222-3333', bxn: 2, st: 'todo' },
  { id: 'b', w: '900000005678, 900000001234', st: 'todo' },
  { id: 'c', w: '800000001234', st: 'todo' },
  { id: 'd', w: '700000009999', st: 'done' },
  { id: 'e', w: '', st: 'todo' },
];

ok(digits('A-12 34') === '1234', '숫자만');
ok(waybills(P()[1]).join() === '900000005678,900000001234', '운송장 여러 개');
let L = P();
let m = matchCode('BX111122223333-02', L);
ok(m.how === 'full' && m.hits.map(x => x.id).join() === 'a', '바코드 안에 운송장 전체 → 그 주문');
m = matchCode('900000005678', L);
ok(m.how === 'full' && m.hits[0].id === 'b', '두 번째 운송장도 찾음');
m = matchCode('1234', L);
ok(m.how === 'last4' && m.hits.map(x => x.id).join() === 'b,c', '끝 4자리 겹치면 둘 다 (사람이 고름)');
m = matchCode('ZZ55559999', L);
ok(m.hits.length === 0, '완료된 건은 안 찾음');
ok(matchCode('12', L).hits.length === 0, '4자리 미만은 무시');
m = matchCode('4455667788995678', L);
ok(m.how === 'last4' && m.hits[0].id === 'b', '운송장 없는 박스 코드는 끝 4자리로');

const a = L[0];
let r = scanBox(a, 'BOX-1');
ok(r.res === 'ok' && a.lb === 1 && !a.ld && a.lc.join() === 'BOX-1', '첫 박스');
r = scanBox(a, 'BOX-1');
ok(r.res === 'dup' && a.lb === 1, '같은 박스 두 번은 중복');
r = scanBox(a, 'BOX-2');
ok(r.res === 'ok' && a.lb === 2 && a.ld === 1, '두 박스 → 상차 완료');
r = scanBox(a, 'BOX-3');
ok(r.res === 'grew' && a.bxn === 3 && a.lb === 3 && a.ld === 1, '박스 수보다 많으면 박스 수 늘림');
r = scanBox(a, '');
ok(r.res === 'full' && a.lb === 3, '손 입력인데 다 실었으면 그대로');
const c = L[2];
r = scanBox(c, '');
ok(r.res === 'ok' && c.lb === 1 && c.ld === 1 && !c.lc, '손 입력: 코드 없이 한 상자');
const old = { ld: 1, bxn: 2, st: 'todo' };
r = scanBox(old, 'NEW');
ok(r.res === 'grew' && old.bxn === 3 && old.lb === 3, '기록장 데이터(ld만 있음)에서도 동작');
ok(notLoaded(L).map(x => x.id).join() === 'b,e', '덜 실은 건: ' + notLoaded(L).map(x => x.id).join());
