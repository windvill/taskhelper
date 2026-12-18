// 배송 경로: 지도 핀 순서 · 네이버지도 여러 곳 길안내. DOM 없이 순수 함수라 node로 테스트한다.
import { mapQuery } from './contact.js';

// 예정 묶음(같은 집 여러 건 = 한 묶음) → 지도에 찍을 곳들. 순서는 [예정] 목록 순서 그대로.
// groups: [{ k, items: [{ a, c, p, q, st }] }]
export function stopsOf(groups) {
  return groups.map((g, i) => {
    const f = g.items[0] || {};
    const done = g.items.every(p => p.st && p.st !== 'todo');
    return { n: i + 1, k: g.k, a: f.a || '', q: mapQuery(f.a), c: f.c || '', t: f.t || '', done, items: g.items };
  });
}

// 남은 곳(완료 안 된 곳, 좌표 있는 곳)
export const leftStops = stops => stops.filter(s => !s.done && s.lat != null && s.lng != null);

// 네이버지도 길안내: 경유지 최대 5곳 + 도착지 = 한 번에 6곳. 넘으면 6곳씩 나눈다.
export const NAVER_MAX = 6;
export function chunks(list, n = NAVER_MAX) {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

// 출발지는 비워 둔다 → 네이버지도가 지금 위치에서 출발.
// 이름에 고객 이름은 안 넣는다 (번호 + 주소만).
const nm = s => `${s.n}번 ${s.q || s.a || ''}`.trim();
export function naverRouteUrl(stops, appname = 'taskhelper') {
  if (!stops.length) return '';
  const pts = stops.slice(0, NAVER_MAX);
  const dest = pts[pts.length - 1];
  const prm = new URLSearchParams();
  prm.set('dlat', dest.lat); prm.set('dlng', dest.lng); prm.set('dname', nm(dest));
  pts.slice(0, -1).forEach((s, i) => {
    prm.set(`v${i + 1}lat`, s.lat); prm.set(`v${i + 1}lng`, s.lng); prm.set(`v${i + 1}name`, nm(s));
  });
  prm.set('appname', appname);
  return 'nmap://route/car?' + prm.toString();
}

// 안드로이드는 intent:// 로 (네이버지도 앱이 없으면 플레이스토어)
export function naverRouteHref(stops, android = true) {
  const u = naverRouteUrl(stops);
  if (!u || !android) return u;
  const rest = u.slice('nmap://'.length);
  return `intent://${rest}#Intent;scheme=nmap;package=com.nhn.android.nmap;end`;
}

// 한 곳 길안내 (좌표 있으면 좌표로 — 주소 검색보다 정확)
export function naverOneHref(s, android = true) {
  return naverRouteHref([s], android);
}
