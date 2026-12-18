// 사진 기록 계산 (도장 글자·파일 이름·크기). DOM 없이 순수 함수라 node로 테스트한다.
// 타임마크 대신: 앱 안에서 후방 카메라로 찍고, 사진 아래에 시간·GPS·주소 글자를 넣는다.

export const KINDS = [['load', '상차'], ['site', '배송지']];
export const kindLabel = k => (KINDS.find(x => x[0] === k) || KINDS[1])[1];

const WD = '일월화수목금토';
const p2 = n => String(n).padStart(2, '0');

// 2026.12.17 (목) 14:32:05 — 휴대폰 시간대 기준
export function fmtTime(t) {
  const d = new Date(t);
  return `${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())} (${WD[d.getDay()]}) ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}

// 37.41234, 127.25678 (±12m). 위치를 못 받았으면 빈 문자열.
export function fmtGps(g) {
  if (!g || !Number.isFinite(+g.lat) || !Number.isFinite(+g.lng)) return '';
  const acc = Number.isFinite(+g.acc) && g.acc > 0 ? ` (±${Math.round(g.acc)}m)` : '';
  return `${(+g.lat).toFixed(5)}, ${(+g.lng).toFixed(5)}${acc}`;
}

// 위치가 너무 오래됐거나(2분) 오차가 크면(300m) 믿지 않는다
export function gpsOk(g, now = Date.now()) {
  return !!g && fmtGps(g) !== '' && (g.at == null || now - g.at <= 120000) && (g.acc == null || g.acc <= 300);
}

const last4 = w => String(w || '').replace(/\D/g, '').slice(-4);

// 사진 아래 띠에 들어갈 줄들. 고객 이름·전화번호는 넣지 않는다(사진이 밖으로 나가도 괜찮게).
// shot: { t, kind, gps, here(찍은 곳 주소), a(상차면 설정의 상차지 주소, 배송지면 고객 주소), p(제품), w(운송장) }
export function stampLines(shot) {
  const lines = [`${fmtTime(shot.t)}  ·  ${kindLabel(shot.kind)}`];
  // here = GPS로 찾은 찍은 곳 주소.
  // 상차 사진: 찍은 곳(없으면 a = 설정의 상차지 주소)을 "상차지"로. 배송지 사진: a = 고객 주소, 그 아래 찍은 곳.
  const here = String(shot.here || '').trim(), a = String(shot.a || '').trim();
  if (shot.kind === 'load') { if (here || a) lines.push('상차지: ' + (here || a)); }
  else {
    if (a) lines.push('배송 주소: ' + a);
    if (here) lines.push('찍은 곳: ' + here);
  }
  const g = fmtGps(shot.gps);
  lines.push(g ? `${here ? 'GPS' : '찍은 곳 GPS'} ${g}` : 'GPS 위치 없음');
  const info = [shot.p && String(shot.p).trim(), last4(shot.w) && `운송장 …${last4(shot.w)}`].filter(Boolean).join('  ·  ');
  if (info) lines.push(info);
  return lines;
}

// 갤러리에 저장할 파일 이름: 20261217_143205_site_1234.jpg (같은 초에 여러 장이면 n 붙임)
// 한글 파일 이름은 크롬 다운로드에서 "download"로 바뀌는 경우가 있어 영문(load/site)으로 쓴다.
export function photoName(shot, n = 0) {
  const d = new Date(shot.t);
  const ts = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  return [ts, shot.kind === 'load' ? 'load' : 'site', last4(shot.w), n ? String(n) : ''].filter(Boolean).join('_') + '.jpg';
}

// 처음 고를 종류: 아직 다 안 실었으면 상차, 다 실었거나 완료면 배송지
export function defaultKind(p, loadedAll) {
  if (!p) return 'site';
  if (p.st === 'done') return 'site';
  return loadedAll ? 'site' : 'load';
}

// 긴 변을 max로 줄인 크기 (키우지는 않음)
export function fitSize(w, h, max = 1600) {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

// 도장 띠 글자 크기: 사진 짧은 변의 3.2% (최소 14px)
export const stampFont = (w, h) => Math.max(14, Math.round(Math.min(w, h) * 0.032));

// 사진 목록 정리: 찍은 순서대로, 종류별 개수
export function photoSummary(list) {
  const s = { n: list.length, load: 0, site: 0 };
  for (const x of list) s[x.kind === 'load' ? 'load' : 'site']++;
  return s;
}
