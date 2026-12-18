// 두 휴대폰 동기화 검사 (가짜 서버·가짜 데이터). 실행: node tests/sync.test.mjs
import { stable, diff, markPushed, applyRows, lastStamp } from '../js/sync.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

ok(stable({ b: 1, a: [1, { d: 2, c: 3 }] }) === stable({ a: [1, { c: 3, d: 2 }], b: 1 }), '키 순서 달라도 같음');
ok(stable({ a: undefined, b: 1 }) === stable({ b: 1 }), 'undefined 칸은 없는 것과 같음');

// 가짜 서버: cloud.js와 같은 순서 (첫 동기화면 받기 먼저 → 올리기 → 받기)
let clock = 0;
const server = new Map();
const ts = () => new Date(Date.UTC(2026, 11, 18, 0, 0, 0) + ++clock * 1000).toISOString();
const upsert = rows => rows.forEach(r => server.set(r.kind + ':' + r.id, { ...JSON.parse(JSON.stringify(r)), updated_at: ts() }));
const pull = since => [...server.values()].filter(r => !since || r.updated_at > since).sort((a, b) => a.updated_at.localeCompare(b.updated_at));

const phone = data => ({ D: { rates: { lift: 10000 }, presets: [], co: {}, prefs: {}, items: [], plans: [], ...data }, st: { snap: {}, last: '', first: true } });
function sync(P) {
  let changed = 0;
  if (P.st.first) {
    const rows = pull('');
    changed += applyRows(P.D, rows, P.st.snap, { first: true }).changed;
    P.st.last = lastStamp(rows, P.st.last); P.st.first = false;
  }
  const { ups, dels } = diff(P.D, P.st.snap);
  upsert([...ups.map(r => ({ ...r, deleted: false })), ...dels.map(r => ({ ...r, data: null, deleted: true }))]);
  markPushed(P.st.snap, ups, dels);
  const since = P.st.last ? new Date(Date.parse(P.st.last) - 5000).toISOString() : '';
  const got = pull(since);
  changed += applyRows(P.D, got, P.st.snap).changed;
  P.st.last = lastStamp(got, P.st.last);
  return changed;
}

// A폰: 기록장 데이터가 있는 폰
const A = phone({ items: [{ id: 'i1', d: '2026-12-01', p: '테스트 의자', fee: 13100 }], plans: [{ id: 'p1', d: '2026-12-19', c: '가*', st: 'todo' }] });
sync(A);
ok(server.size === 3, '첫 동기화: 기록 1 + 예정 1 + 설정 1 올라감');
ok(diff(A.D, A.st.snap).ups.length === 0, '올린 뒤엔 올릴 것 없음');

// B폰: 비어 있는 폰 → 로그인하면 A 데이터를 받음
const B = phone({ rates: { lift: 99999 } });
const n = sync(B);
ok(B.D.items.length === 1 && B.D.plans.length === 1 && n >= 2, 'B폰이 A 데이터 받음');
ok(B.D.rates.lift === 10000, '첫 동기화는 서버 설정이 이김');

// B폰에서 배송 완료 → A폰에 반영
B.D.plans[0].st = 'done';
B.D.items.push({ id: 'i2', d: '2026-12-19', p: '테스트 서랍장', fee: 16500 });
sync(B);
sync(A);
ok(A.D.plans[0].st === 'done' && A.D.items.length === 2, 'B폰 완료·새 기록이 A폰에 옴');

// A폰에서 지우기 → B폰에서도 사라짐
A.D.items = A.D.items.filter(x => x.id !== 'i1');
sync(A); sync(B);
ok(B.D.items.length === 1 && B.D.items[0].id === 'i2', 'A폰 삭제가 B폰에도');
ok(server.get('item:i1').deleted === true, '서버엔 지움 표시');

// 같은 건을 두 폰에서 고치면 나중에 올린 쪽
A.D.plans[0].m = 'A 메모'; B.D.plans[0].m = 'B 메모';
sync(A); sync(B); sync(A);
ok(A.D.plans[0].m === 'B 메모' && B.D.plans[0].m === 'B 메모', '둘 다 고치면 나중에 올린 B가 남음');

// 받는 사이에 고친 건(아직 못 올림)은 받은 걸로 덮지 않음
B.D.plans[0].t = '9:00';
sync(B);
A.D.plans[0].t = '10:00';           // A가 고쳤지만 아직 안 올림
const rows = pull('');               // 서버엔 B의 9:00
applyRows(A.D, rows, A.st.snap);
ok(A.D.plans[0].t === '10:00', '못 올린 내 수정은 안 덮음');
sync(A); sync(B);
ok(B.D.plans[0].t === '10:00', '다음 동기화 때 내 수정이 올라감');

// 같은 기록장 파일을 B폰에도 가져옴(같은 id) → 서버 내용이 이김, 중복 없음
B.D.items.push({ id: 'i2', d: '2026-12-19', p: '옛 이름', fee: 0 });
B.D.items = B.D.items.filter((x, i, a) => a.findIndex(y => y.id === x.id) === i); // 앱 가져오기는 같은 id 건너뜀
sync(B);
ok(B.D.items.filter(x => x.id === 'i2').length === 1, '같은 id 중복 없음');

// 사진 줄은 따로 돌려줌
const r = applyRows(B.D, [{ kind: 'photo', id: 'ph1', data: { pid: 'p1' } }], B.st.snap);
ok(r.photos.length === 1 && r.changed === 0, '사진 줄은 따로');

// 설정(단가) 동기화
A.D.rates = { lift: 12000 };
sync(A); sync(B);
ok(B.D.rates.lift === 12000, '단가 바꾸면 다른 폰에도');
ok(lastStamp([{ updated_at: '2026-12-18T00:00:02Z' }, { updated_at: '2026-12-18T00:00:09Z' }], '2026-12-18T00:00:05Z') === '2026-12-18T00:00:09Z', '마지막 서버 시각');
