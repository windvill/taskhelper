// 사진 도장 글자·파일 이름 검사 (가짜 데이터). 실행: TZ=Asia/Seoul node tests/photo.test.mjs
import { fmtTime, fmtGps, gpsOk, stampLines, photoName, defaultKind, fitSize, stampFont, photoSummary, kindLabel } from '../js/photo.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const t = new Date(2026, 11, 17, 9, 5, 7).getTime(); // 2026-12-17 (목) 09:05:07 휴대폰 시간
ok(fmtTime(t) === '2026.12.17 (목) 09:05:07', '시간 글자 ' + fmtTime(t));
ok(fmtGps({ lat: 37.4123456, lng: 127.2567891, acc: 12.4 }) === '37.41235, 127.25679 (±12m)', 'GPS 글자');
ok(fmtGps({ lat: 37.1, lng: 127.2 }) === '37.10000, 127.20000', 'GPS 오차 없으면 생략');
ok(fmtGps(null) === '' && fmtGps({ lat: NaN, lng: 1 }) === '', 'GPS 없음');
const now = 1_000_000;
ok(gpsOk({ lat: 1, lng: 2, acc: 20, at: now - 5000 }, now), '새 위치는 씀');
ok(!gpsOk({ lat: 1, lng: 2, acc: 20, at: now - 200000 }, now), '2분 넘은 위치는 안 씀');
ok(!gpsOk({ lat: 1, lng: 2, acc: 800, at: now }, now), '오차 300m 넘으면 안 씀');

const shot = { t, kind: 'site', gps: { lat: 37.5, lng: 127.1, acc: 8 }, a: ' 가짜시 가짜구 테스트로 1 ', p: '테스트 옷장', w: '900000001234, 900000005678', c: '홍길동', ph: '010-0000-0000' };
const L = stampLines(shot);
ok(L[0] === '2026.12.17 (목) 09:05:07  ·  배송지', '첫 줄: 시간·종류');
ok(L[1] === '배송 주소: 가짜시 가짜구 테스트로 1', '주소 줄');
ok(L[2] === '찍은 곳 GPS 37.50000, 127.10000 (±8m)', 'GPS 줄');
ok(L[3] === '테스트 옷장  ·  운송장 …5678', '제품·운송장 끝 4자리');
ok(!L.join().includes('홍길동') && !L.join().includes('010'), '이름·전화번호는 사진에 안 넣음');
ok(stampLines({ ...shot, kind: 'load', a: '가짜시 물류로 9' })[1] === '상차지: 가짜시 물류로 9', '상차 사진: 찍은 곳 없으면 설정 주소');
ok(stampLines({ ...shot, kind: 'load', a: '설정 주소', here: '가짜시 공장로 1' })[1] === '상차지: 가짜시 공장로 1', '상차 사진: 찍은 곳 주소 우선');
const LS = stampLines({ ...shot, here: '가짜시 가짜구 테스트로 3' });
ok(LS[1] === '배송 주소: 가짜시 가짜구 테스트로 1' && LS[2] === '찍은 곳: 가짜시 가짜구 테스트로 3' && LS[3].startsWith('GPS 37.5'), '배송지 사진: 고객 주소 + 찍은 곳');
const L2 = stampLines({ t, kind: 'load' });
ok(L2.length === 2 && L2[0].endsWith('상차') && L2[1] === 'GPS 위치 없음', '주소·GPS 없을 때');

ok(photoName(shot) === '20261217_090507_site_5678.jpg', '파일 이름 ' + photoName(shot));
ok(photoName({ t, kind: 'load' }, 2) === '20261217_090507_load_2.jpg', '같은 초 두 번째');
ok(/^[A-Za-z0-9_.]+$/.test(photoName(shot)), '파일 이름은 영문·숫자만');

ok(defaultKind({ st: 'todo' }, false) === 'load', '덜 실었으면 상차');
ok(defaultKind({ st: 'todo' }, true) === 'site', '다 실었으면 배송지');
ok(defaultKind({ st: 'done' }, false) === 'site', '완료 건은 배송지');
ok(kindLabel('xx') === '배송지', '모르는 종류는 배송지');

let s = fitSize(4000, 3000); ok(s.w === 1600 && s.h === 1200, '큰 사진 줄이기');
s = fitSize(800, 600); ok(s.w === 800 && s.h === 600, '작은 사진은 그대로');
s = fitSize(1080, 1920); ok(s.w === 900 && s.h === 1600, '세로 사진');
ok(stampFont(1600, 1200) === 38 && stampFont(300, 200) === 14, '도장 글자 크기');
const ps = photoSummary([{ kind: 'load' }, { kind: 'site' }, { kind: 'site' }]);
ok(ps.n === 3 && ps.load === 1 && ps.site === 2, '종류별 개수');
