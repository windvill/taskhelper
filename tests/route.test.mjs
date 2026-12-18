// 지도 핀 순서 · 네이버지도 여러 곳 길안내 주소
import { stopsOf, leftStops, chunks, naverRouteUrl, naverRouteHref, NAVER_MAX } from '../js/route.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const groups = [
  { k: 'a', items: [{ c: '가', a: '가짜시 하나로 1, 101동 1203호', p: '옷장', st: 'done' }] },
  { k: 'b', items: [{ c: '나', a: '가짜시 둘로 2', p: '침대', st: 'todo' }, { c: '나', a: '가짜시 둘로 2', p: '협탁', st: 'done' }] },
  { k: 'c', items: [{ c: '다', a: '가짜시 셋로 3 (3층)', p: '소파' }] },
];
const S = stopsOf(groups);
ok(S.map(s => s.n).join() === '1,2,3', '목록 순서대로 번호');
ok(S[0].done && !S[1].done && !S[2].done, '묶음 안 건이 다 끝나야 완료');
ok(S[0].q === '가짜시 하나로 1' && S[2].q === '가짜시 셋로 3', '지도 검색용 주소는 동·호·층 뺌');
S[1].lat = 37.1; S[1].lng = 127.1; S[2].lat = 37.2; S[2].lng = 127.2;
ok(leftStops(S).map(s => s.n).join() === '2,3', '남은 곳 = 안 끝났고 좌표 있는 곳');

const u = new URL(naverRouteUrl(leftStops(S)).replace('nmap://', 'http://x/'));
ok(u.pathname === '/route/car', '네이버 자동차 길찾기');
ok(u.searchParams.get('dlat') === '37.2' && u.searchParams.get('v1lat') === '37.1', '마지막이 도착지, 앞은 경유지');
ok(!u.searchParams.has('slat'), '출발지는 비움 (지금 위치)');
ok(u.searchParams.get('v1name') === '2번 가짜시 둘로 2' && !naverRouteUrl(leftStops(S)).includes(encodeURIComponent('나')), '이름엔 번호·주소만 (고객 이름 안 넣음)');
ok(naverRouteHref(leftStops(S), true).startsWith('intent://route/car?') && naverRouteHref(leftStops(S), true).endsWith('package=com.nhn.android.nmap;end'), '안드로이드는 intent');

const many = Array.from({ length: 14 }, (_, i) => ({ n: i + 1, lat: 37, lng: 127, q: 'x' }));
ok(chunks(many).map(c => c.length).join() === '6,6,2' && NAVER_MAX === 6, '6곳씩 나눔 (경유 5 + 도착 1)');
const u2 = new URL(naverRouteUrl(many).replace('nmap://', 'http://x/'));
ok(u2.searchParams.has('v5lat') && !u2.searchParams.has('v6lat'), '경유지 최대 5곳');
ok(naverRouteUrl([]) === '', '빈 목록');
