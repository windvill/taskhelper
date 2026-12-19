// 사진 찍기: 후방 카메라 화면 + GPS 따라가기 + 사진 아래에 도장(시간·주소·GPS) 넣기.
import { stampLines, fitSize, stampFont } from './photo.js';
import { blobWithExif } from './exif.js';

// 후방 카메라를 video에 띄운다. 돌려주는 것: { stop(), torch(on)|null }
export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('이 브라우저는 카메라를 못 써요');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play().catch(() => {});
  const track = stream.getVideoTracks()[0];
  const caps = track?.getCapabilities?.() || {};
  return {
    torch: caps.torch ? on => track.applyConstraints({ advanced: [{ torch: !!on }] }).catch(() => {}) : null,
    stop() { stream.getTracks().forEach(t => t.stop()); video.srcObject = null; },
  };
}

// 위치 따라가기. onFix({lat,lng,acc,at}) / onErr(메시지). 돌려주는 것: stop()
export function watchGps(onFix, onErr) {
  if (!navigator.geolocation) { onErr?.('이 휴대폰은 위치를 못 써요'); return () => {}; }
  const id = navigator.geolocation.watchPosition(
    p => onFix({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() }),
    e => onErr?.(e.code === 1 ? '위치 권한이 꺼져 있어요' : '위치를 못 찾았어요'),
    { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

// 그림(video·이미지)을 줄여 캔버스에 그리고 아래에 도장 띠를 붙여 JPEG Blob으로.
export async function stampImage(src, sw, sh, shot, max = 1600) {
  const { w, h } = fitSize(sw, sh, max);
  const lines = stampLines(shot);
  const fs = stampFont(w, h), lh = Math.round(fs * 1.35), pad = Math.round(fs * 0.6);
  const band = lines.length * lh + pad * 2;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0, sw, sh, 0, 0, w, h);
  // 사진 위에 반투명 띠 (사진을 가리는 건 맨 아래 조금)
  x.fillStyle = 'rgba(0,0,0,.55)';
  x.fillRect(0, h - band, w, band);
  x.fillStyle = '#ffd54a';
  x.fillRect(0, h - band, Math.max(4, Math.round(fs * 0.3)), band);
  x.textBaseline = 'top';
  lines.forEach((t, i) => {
    x.font = `${i === 0 ? 700 : 500} ${fs}px "Noto Sans KR", "Apple SD Gothic Neo", sans-serif`;
    x.fillStyle = i === 0 ? '#ffd54a' : '#fff';
    x.fillText(fitText(x, t, w - pad * 3), pad * 1.6, h - band + pad + i * lh);
  });
  const jpg = await new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('사진을 못 만들었어요'))), 'image/jpeg', 0.82));
  // 찍은 시각·GPS를 파일 안(EXIF)에도 넣는다 — 배송 앱 등이 촬영 정보 없는 사진을 거절하지 않게
  return blobWithExif(jpg, { t: shot.t, gps: shot.gps, w, h }).catch(() => jpg);
}

// 너무 긴 줄은 끝을 … 으로
function fitText(x, t, maxW) {
  if (x.measureText(t).width <= maxW) return t;
  let s = t;
  while (s.length > 1 && x.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

// 카메라 화면 한 장 찍기
export const shootVideo = (video, shot) => stampImage(video, video.videoWidth, video.videoHeight, shot);

// 카메라가 안 될 때: 휴대폰 기본 카메라로 찍은 파일에 도장
export async function stampFile(file, shot) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  try { return await stampImage(bmp, bmp.width, bmp.height, shot); } finally { bmp.close?.(); }
}
