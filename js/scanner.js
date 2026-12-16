// 후방 카메라 실시간 바코드 스캔.
// 갤럭시 크롬은 BarcodeDetector가 있어 바로 쓰고, 없으면 ZXing(CDN)을 그때만 불러온다.

const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
const WANT = ['code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'upc_e', 'qr_code', 'data_matrix', 'pdf417'];

let zxingP = null;
function loadZXing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  zxingP ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = ZXING_URL; s.async = true;
    s.onload = () => (window.ZXing ? ok(window.ZXing) : no(new Error('ZXing 없음')));
    s.onerror = () => { zxingP = null; no(new Error('바코드 읽기 도구를 못 불러왔어요 (인터넷 확인)')); };
    document.head.appendChild(s);
  });
  return zxingP;
}

async function makeDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const have = await window.BarcodeDetector.getSupportedFormats();
      const formats = WANT.filter(f => have.includes(f));
      if (formats.length) {
        const bd = new window.BarcodeDetector({ formats });
        return { kind: 'native', detect: async src => (await bd.detect(src)).map(b => b.rawValue).filter(Boolean) };
      }
    } catch { /* 아래 ZXing으로 */ }
  }
  const Z = await loadZXing();
  const hints = new Map();
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);
  const cv = document.createElement('canvas');
  const cx = cv.getContext('2d', { willReadFrequently: true });
  return {
    kind: 'zxing',
    detect: async v => {
      // 가운데 띠만 잘라서 읽으면 빠르다
      const w = v.videoWidth, h = v.videoHeight;
      if (!w || !h) return [];
      const ch = Math.round(h * 0.5);
      cv.width = w; cv.height = ch;
      cx.drawImage(v, 0, (h - ch) / 2, w, ch, 0, 0, w, ch);
      try {
        const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)));
        return [reader.decodeWithState(bmp).getText()];
      } catch { return []; }
    },
  };
}

// video 요소에 후방 카메라를 띄우고, 읽힐 때마다 onCode(문자열). 같은 코드는 gap ms 안에 다시 안 보낸다.
// 돌려주는 것: { stop(), torch(on) | null, kind }
export async function startScanner(video, onCode, { gap = 2500 } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('이 브라우저는 카메라를 못 써요');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play().catch(() => {});
  let det;
  try { det = await makeDetector(); } catch (e) { stream.getTracks().forEach(t => t.stop()); throw e; }

  let alive = true, busy = false, timer = 0;
  const last = new Map();
  const tick = async () => {
    if (!alive) return;
    if (!busy && video.readyState >= 2) {
      busy = true;
      try {
        for (const code of await det.detect(video)) {
          const now = Date.now();
          if (now - (last.get(code) || 0) < gap) { last.set(code, now); continue; }
          last.set(code, now);
          onCode(code);
        }
      } catch { /* 한 프레임 실패는 무시 */ }
      busy = false;
    }
    timer = setTimeout(tick, det.kind === 'native' ? 120 : 250);
  };
  tick();

  const track = stream.getVideoTracks()[0];
  const caps = track?.getCapabilities?.() || {};
  return {
    kind: det.kind,
    torch: caps.torch ? on => track.applyConstraints({ advanced: [{ torch: !!on }] }).catch(() => {}) : null,
    stop() {
      alive = false; clearTimeout(timer);
      stream.getTracks().forEach(t => t.stop());
      video.srcObject = null;
    },
  };
}

// 짧은 삑 소리 + 진동 (장갑 끼고 화면 안 봐도 알게)
let ac;
export function beep(good = true) {
  try { navigator.vibrate?.(good ? 80 : [200, 80, 200]); } catch {}
  try {
    ac ??= new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = good ? 1400 : 300;
    g.gain.value = 0.15;
    o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + (good ? 0.09 : 0.3));
  } catch {}
}
