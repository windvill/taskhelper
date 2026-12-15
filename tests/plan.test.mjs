// 배송 예정·달력 계산 검사. 실행: node tests/plan.test.mjs
import { groupKey, loaded, tmin, sortByTime, daySummary, toggleCs, monthCal, sheetRows, SHEET_HEAD } from '../js/plan.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
ok(groupKey({ id: 1 }) !== groupKey({ id: 2 }), '이름·주소 없으면 묶지 않음');
ok(groupKey({ c: '김*수', a: '가짜로 1 (101동)' }) === groupKey({ c: '김*수 ', a: '가짜로1 101동' }), '공백·괄호 달라도 같은 집');
ok(loaded({ ld: 1, bxn: 3 }) === 3 && loaded({ lb: 1, bxn: 3 }) === 1 && loaded({}) === 0, '상차 수 (ld만 있을 때 전부)');
ok(tmin('9:30-10:30') === 570 && tmin('1시 이후') === 780 && tmin('11시') === 660 && tmin('') === 9999, '시간 파싱');
const L = [{ id: 'a', t: '1시', o: 0 }, { id: 'b', t: '9:30', o: 1 }, { id: 'c', t: '', o: 2 }, { id: 'd', t: '11시', o: 3 }];
ok(sortByTime(L).map(x => x.id).join('') === 'bdac', '시간순 정렬: ' + L.sort((a, b) => a.o - b.o).map(x => x.id).join(''));
const sm = daySummary([{ id: 1, c: 'A', st: 'done', bxn: 2, lb: 2 }, { id: 2, c: 'A', st: 'todo', cs: 'no' }, { id: 3, c: 'B', st: 'skip', bxn: 5 }, { id: 4, c: 'C', st: 'todo' }]);
ok(sm.homes === 3 && sm.done === 1 && sm.skip === 1 && sm.noCall === 1 && sm.boxAll === 4 && sm.boxIn === 2 && sm.pct === 33, '하루 요약 ' + JSON.stringify(sm));
ok(toggleCs('no msg', 'ok') === 'ok msg' && toggleCs('ok', 'ok') === '' && toggleCs('', 'emp') === 'emp', '통화완료↔전화안됨 배타');
const M = monthCal('2026-12', [{ d: '2026-12-02', v: 100 }, { d: '2026-12-02', v: 50 }], [{ d: '2026-12-17', st: 'todo' }, { d: '2026-12-17', st: 'skip' }], i => i.v);
ok(M.first === 2 && M.cells.length === 31 && M.cells[1].n === 2 && M.cells[1].amt === 150 && M.cells[16].todo === 1 && M.cells[16].skip === 1 && M.cells[0].wd === 2, '달력 2026-12 (화요일 시작)');
const rows = sheetRows([{ d: '2026-12-01', p: '탭\t들어간', m: '줄\n바꿈', q: 1 }], () => ({ fee: 1, la: 0, da: 0, aa: 0, total: 1 }));
ok(rows[0].split('\t').length === SHEET_HEAD.length && !rows[0].includes('\n'), '엑셀 행: 열 수 맞고 탭·줄바꿈 제거');
