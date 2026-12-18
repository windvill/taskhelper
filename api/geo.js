// GPS 좌표 → 주소 (상차 사진에 "찍은 곳" 주소를 자동으로 넣기 위해)
// KAKAO_REST_KEY(Vercel 환경 변수)가 있으면 카카오 지도(국내 주소가 정확), 없으면 OpenStreetMap(Nominatim, 키 없음).
// 좌표는 이 함수에서만 쓰고 저장하지 않는다.
export default async function handler(req, res) {
  const lat = +req.query.lat, lng = +req.query.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'lat, lng 필요' });
  }
  res.setHeader('Cache-Control', 'no-store');
  const key = (process.env.KAKAO_REST_KEY || '').trim();
  try {
    const addr = key ? await kakao(lat, lng, key) : await osm(lat, lng);
    return res.status(200).json({ ok: !!addr, addr: addr || '', src: key ? 'kakao' : 'osm' });
  } catch (e) {
    return res.status(200).json({ ok: false, addr: '', error: String(e?.message || e) });
  }
}

async function get(url, headers) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { headers, signal: ctl.signal });
    if (!r.ok) throw new Error('주소 서버 ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function kakao(lat, lng, key) {
  const j = await get(`https://dapi.kakao.com/v2/local/geo/coord2address.json?x=${lng}&y=${lat}`, { Authorization: 'KakaoAK ' + key });
  const d = j.documents?.[0];
  if (!d) return '';
  const road = d.road_address, lot = d.address;
  if (road?.address_name) return road.address_name + (road.building_name ? ` (${road.building_name})` : '');
  return lot?.address_name || '';
}

export function osmText(j) {
  const a = j?.address || {};
  const parts = [
    a.province || a.state, a.city, a.county, a.borough || a.city_district,
    a.town || a.village || a.suburb, a.quarter, a.road, a.house_number,
  ].filter(Boolean);
  const uniq = parts.filter((x, i) => parts.indexOf(x) === i);
  let s = uniq.join(' ');
  if (!s && j?.display_name) {
    s = j.display_name.split(',').map(x => x.trim()).filter(x => x && x !== '대한민국' && !/^\d{5}$/.test(x)).reverse().join(' ');
  }
  const name = j?.name && /[가-힣]/.test(j.name) && !uniq.includes(j.name) && j.name !== a.road ? ` (${j.name})` : '';
  return s ? s + name : '';
}

async function osm(lat, lng) {
  const j = await get(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&accept-language=ko`, { 'User-Agent': 'taskhelper-app/1.0' });
  return osmText(j);
}
