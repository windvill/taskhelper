// 현장 바로가기: 전화 · 문자 · 길찾기 링크 만들기. DOM 없이 순수 함수라 node로 테스트한다.

// 길찾기 앱. 안드로이드 크롬에서는 intent:// 로 앱을 열고, 앱이 없으면 fallback(웹 지도/플레이스토어)으로 간다.
export const NAV_APPS = [
  { k: 'kakao', label: '카카오맵', pkg: 'net.daum.android.map' },
  { k: 'tmap', label: '티맵', pkg: 'com.skt.tmap.ku' },
  { k: 'naver', label: '네이버지도', pkg: 'com.nhn.android.nmap' },
];

export const DEFAULT_SMS = '안녕하세요, {이름}님. 가구 배송 기사입니다. {날짜} {시간} {제품} 배송 예정입니다. 도착 전에 다시 연락드리겠습니다.';

// 전화번호 칸에서 번호들을 뽑는다. "010-1234-5678 / 0507-1234-5678", "01012345678,0212345678" 모두 처리.
export function phones(s) {
  const out = [];
  for (const part of String(s ?? '').split(/[,/;|\n]|\s{2,}/)) {
    const d = part.replace(/^\s*\+82\s*-?\s*/, '0').replace(/\D/g, '');
    if (d.length >= 8 && d.length <= 12 && !out.includes(d)) out.push(d);
  }
  // 구분자 없이 공백 하나로 붙은 번호 (예: "010 1234 5678 010 2222 3333")
  if (!out.length) {
    const d = String(s ?? '').replace(/\D/g, '');
    if (d.length >= 8 && d.length <= 12) out.push(d);
  }
  return out;
}

// 보기 좋게: 01012345678 → 010-1234-5678, 050712345678 → 0507-1234-5678, 0212345678 → 02-1234-5678
export function fmtPhone(d) {
  d = String(d ?? '').replace(/\D/g, '');
  if (d.startsWith('02')) return d.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3');
  if (/^050\d/.test(d) && d.length === 12) return d.replace(/^(\d{4})(\d{4})(\d{4})$/, '$1-$2-$3');
  if (d.length === 8) return d.replace(/^(\d{4})(\d{4})$/, '$1-$2'); // 1588-xxxx
  return d.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
}

export const telHref = d => 'tel:' + String(d).replace(/\D/g, '');

// 안드로이드 문자앱: sms:번호?body=내용
export const smsHref = (d, body = '') =>
  'sms:' + String(d).replace(/\D/g, '') + (body ? '?body=' + encodeURIComponent(body) : '');

// 문자 틀 채우기: {이름} {날짜} {시간} {제품} {주소}. 날짜는 "12월 15일", 시간이 있으면 "9:30-10:30 사이".
export function fillSms(tpl, p = {}) {
  const t = (p.t || '').trim();
  return String(tpl || DEFAULT_SMS)
    .replace(/\{이름\}/g, (p.c || '고객').trim())
    .replace(/\{날짜\}/g, /^\d{4}-\d{2}-\d{2}$/.test(p.d || '') ? `${+p.d.slice(5, 7)}월 ${+p.d.slice(8)}일` : '')
    .replace(/\{시간\}/g, t ? t + ' 사이' : '')
    .replace(/\{제품\}/g, (p.p || '가구').trim())
    .replace(/\{주소\}/g, (p.a || '').trim())
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// 주소에서 동·호수, 괄호 메모를 떼어 지도 검색이 잘 되게 한다.
// "경기 광주시 오포읍 문형로 12 (문형동) 101동 1203호" → "경기 광주시 오포읍 문형로 12"
export function mapQuery(a) {
  let s = String(a ?? '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*,.*$/, '');                         // 쉼표 뒤 상세주소
  s = s.replace(/\s+\d+\s*동\s*\d+\s*호.*$/, '');      // 101동 1203호
  s = s.replace(/\s+\d+\s*-\s*\d+\s*호.*$/, '');        // 101-1203호
  s = s.replace(/\s+\d+\s*호.*$/, '');                   // 1203호
  s = s.replace(/\s+\d+\s*층.*$/, '');                   // 3층
  return s.trim();
}

function webUrl(app, q) {
  const e = encodeURIComponent(q);
  if (app === 'naver') return 'https://m.map.naver.com/search2/search.naver?query=' + e;
  return 'https://map.kakao.com/link/search/' + e; // 카카오, 티맵(웹 지도 없음) 공통 대체
}

// 길찾기 링크. android=true면 intent://(앱 우선, 없으면 웹), 아니면 웹 지도.
export function navHref(app, address, android = true) {
  const q = mapQuery(address);
  if (!q) return '';
  const A = NAV_APPS.find(x => x.k === app) || NAV_APPS[0];
  const web = webUrl(A.k, q);
  if (!android) return web;
  const e = encodeURIComponent(q);
  const path = {
    kakao: 'search?q=' + e,
    tmap: 'search?name=' + e,
    naver: 'search?query=' + e + '&appname=taskhelper',
  }[A.k];
  const scheme = { kakao: 'kakaomap', tmap: 'tmap', naver: 'nmap' }[A.k];
  return `intent://${path}#Intent;scheme=${scheme};package=${A.pkg};S.browser_fallback_url=${encodeURIComponent(web)};end`;
}

export const isAndroid = (ua = globalThis.navigator?.userAgent || '') => /Android/i.test(ua);
