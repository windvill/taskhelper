// 사진 파일 안에 촬영 정보(EXIF: 찍은 시각·GPS) 넣기.
// 캔버스로 만든 JPEG에는 EXIF가 없어서, 찍은 시각·위치를 확인하는 앱(배송 앱 등)이 사진을 안 받을 수 있다.
// DOM 없이 바이트만 다루는 순수 함수라 node로 테스트한다.

const p2 = n => String(n).padStart(2, '0');
// EXIF 날짜는 휴대폰 시간(현지 시각) 'YYYY:MM:DD HH:MM:SS'
export const exifDate = t => { const d = new Date(t); return `${d.getFullYear()}:${p2(d.getMonth() + 1)}:${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
const tzStr = t => { const m = -new Date(t).getTimezoneOffset(); return `${m < 0 ? '-' : '+'}${p2(Math.floor(Math.abs(m) / 60))}:${p2(Math.abs(m) % 60)}`; };

// 도·분·초 (유리수 3개)
const dms = v => { v = Math.abs(v); const d = Math.floor(v), mf = (v - d) * 60, m = Math.floor(mf), s = Math.round((mf - m) * 60 * 10000); return [[d, 1], [m, 1], [s, 10000]]; };

// 태그 종류: 2=ASCII, 3=SHORT, 4=LONG, 5=RATIONAL, 1=BYTE, 7=UNDEFINED
function ifd(entries, base, next = 0) {
  // entries: [tag, type, value] — 값이 4바이트 넘으면 뒤쪽 데이터 영역에 둔다
  const enc = new TextEncoder();
  const items = entries.sort((a, b) => a[0] - b[0]).map(([tag, type, v]) => {
    let bytes;
    if (type === 2) bytes = [...enc.encode(v), 0];
    else if (type === 3) bytes = [].concat(...[].concat(v).map(x => [x >> 8 & 255, x & 255]));
    else if (type === 4) bytes = [].concat(...[].concat(v).map(x => [x >>> 24 & 255, x >> 16 & 255, x >> 8 & 255, x & 255]));
    else if (type === 5) bytes = [].concat(...v.map(([a, b]) => [a, b].flatMap(x => [x >>> 24 & 255, x >> 16 & 255, x >> 8 & 255, x & 255])));
    else bytes = [...v];
    const count = type === 2 || type === 1 || type === 7 ? bytes.length : type === 3 ? bytes.length / 2 : type === 4 ? bytes.length / 4 : bytes.length / 8;
    return { tag, type, count, bytes };
  });
  const head = 2 + items.length * 12 + 4;
  let dataOff = base + head;
  const out = [items.length >> 8, items.length & 255], data = [];
  for (const it of items) {
    out.push(it.tag >> 8, it.tag & 255, it.type >> 8, it.type & 255, it.count >>> 24 & 255, it.count >> 16 & 255, it.count >> 8 & 255, it.count & 255);
    if (it.bytes.length <= 4) out.push(...it.bytes, ...Array(4 - it.bytes.length).fill(0));
    else {
      const o = dataOff + data.length;
      out.push(o >>> 24 & 255, o >> 16 & 255, o >> 8 & 255, o & 255);
      data.push(...it.bytes); if (data.length % 2) data.push(0);
    }
  }
  out.push(next >>> 24 & 255, next >> 16 & 255, next >> 8 & 255, next & 255);
  return [...out, ...data];
}

// 이 휴대폰의 실제 제조사·모델 (갤럭시 크롬은 모델명을 알려 준다: SM-S918N 등). 못 알면 빈 값.
let dev = null;
export async function deviceInfo() {
  if (dev) return dev;
  dev = { make: '', model: '' };
  try {
    const h = await navigator.userAgentData?.getHighEntropyValues?.(['model', 'platform']);
    const model = (h?.model || '').trim();
    if (model) dev = { make: /^SM-|^Galaxy/i.test(model) ? 'samsung' : '', model };
  } catch { /* 모르면 비워 둠 */ }
  return dev;
}

// APP1 Exif 세그먼트 바이트. meta: { t(ms), gps: {lat,lng,acc}|null, w, h, make, model }
// 프로그램 이름(Software)은 넣지 않는다 — "편집된 사진"으로 보여 거절될 수 있어서.
export function exifSegment({ t, gps, w, h, make = '', model = '' }) {
  const dt = exifDate(t), tz = tzStr(t);
  const ifd0 = off => [
    ...(make ? [[0x010f, 2, make]] : []),    // 제조사
    ...(model ? [[0x0110, 2, model]] : []),  // 모델
    [0x0112, 3, 1],                 // 방향: 그대로
    [0x0132, 2, dt],                // 날짜
    [0x8769, 4, off.exif],          // Exif IFD 위치
    ...(gps ? [[0x8825, 4, off.gps]] : []),
  ];
  const exifE = [
    [0x9000, 7, [48, 50, 51, 50]],  // Exif 2.32
    [0x9003, 2, dt],                // 찍은 시각
    [0x9004, 2, dt],
    [0x9010, 2, tz], [0x9011, 2, tz],
    [0xa002, 4, w || 0], [0xa003, 4, h || 0],
  ];
  const gpsE = gps ? (() => {
    const u = new Date(t);
    return [
      [0x0000, 1, [2, 3, 0, 0]],
      [0x0001, 2, gps.lat < 0 ? 'S' : 'N'], [0x0002, 5, dms(gps.lat)],
      [0x0003, 2, gps.lng < 0 ? 'W' : 'E'], [0x0004, 5, dms(gps.lng)],
      [0x0007, 5, [[u.getUTCHours(), 1], [u.getUTCMinutes(), 1], [u.getUTCSeconds(), 1]]],
      [0x001d, 2, `${u.getUTCFullYear()}:${p2(u.getUTCMonth() + 1)}:${p2(u.getUTCDate())}`],
      ...(Number.isFinite(+gps.acc) && gps.acc > 0 ? [[0x001f, 5, [[Math.round(gps.acc * 10), 10]]]] : []),
    ];
  })() : null;
  // 위치 계산: TIFF 머리(8) → IFD0 → Exif IFD → GPS IFD
  const len0 = ifd(ifd0({ exif: 0, gps: 0 }), 8).length;
  const lenE = ifd(exifE, 0).length;
  const off = { exif: 8 + len0, gps: 8 + len0 + lenE };
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, ...ifd(ifd0(off), 8), ...ifd(exifE, off.exif), ...(gpsE ? ifd(gpsE, off.gps) : [])];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]; // "Exif\0\0"
  const L = body.length + 2;
  return new Uint8Array([0xff, 0xe1, L >> 8, L & 255, ...body]);
}

// JPEG 안에 EXIF가 이미 있나
export function hasExif(u) {
  if (u[0] !== 0xff || u[1] !== 0xd8) return false;
  let p = 2;
  while (p + 4 < u.length && u[p] === 0xff) {
    const m = u[p + 1], len = u[p + 2] << 8 | u[p + 3];
    if (m === 0xe1 && u[p + 4] === 0x45 && u[p + 5] === 0x78 && u[p + 6] === 0x69 && u[p + 7] === 0x66) return true;
    if (m === 0xda) break;
    p += 2 + len;
  }
  return false;
}

// 12/19 첫 버전이 넣은 EXIF(프로그램 이름 taskhelper)인가 — 그건 새로 바꿔 넣는다
const OLD = [...'taskhelper'].map(c => c.charCodeAt(0));
function oldExif(u) {
  if (!(u[2] === 0xff && u[3] === 0xe1)) return false;
  const end = 4 + (u[4] << 8 | u[5]);
  outer: for (let i = 4; i < end - OLD.length; i++) { for (let k = 0; k < OLD.length; k++) if (u[i + k] !== OLD[k]) continue outer; return true; }
  return false;
}

// JPEG 바이트에 EXIF 넣기 (맨 앞 SOI 바로 뒤, JFIF APP0는 뺌 — EXIF 규격). 이미 있으면 그대로.
export function withExif(u, meta) {
  if (u[0] !== 0xff || u[1] !== 0xd8) return u;
  const old = oldExif(u);
  if (hasExif(u) && !old) return u;
  let p = 2;
  if (old) p = 4 + (u[4] << 8 | u[5]);
  else if (u[2] === 0xff && u[3] === 0xe0) p = 4 + (u[4] << 8 | u[5]);
  const seg = exifSegment(meta);
  const out = new Uint8Array(2 + seg.length + u.length - p);
  out.set([0xff, 0xd8]); out.set(seg, 2); out.set(u.subarray(p), 2 + seg.length);
  return out;
}

// 브라우저용: Blob → EXIF 들어간 Blob
export async function blobWithExif(blob, meta) {
  const u = new Uint8Array(await blob.arrayBuffer());
  const o = withExif(u, { ...(await deviceInfo()), ...meta });
  return o === u ? blob : new Blob([o], { type: 'image/jpeg' });
}
