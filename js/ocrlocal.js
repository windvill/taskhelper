// 휴대폰 안에서 사진 글자 읽기 (무료, API 키 없음). Tesseract.js를 처음 쓸 때만 CDN에서 받는다.
// 한국어 데이터(약 1.5MB)는 처음 한 번 받고 휴대폰(IndexedDB)에 남아서 다음부터는 바로 된다.
// 사진은 어디에도 올리지 않는다. 업무폰처럼 갤러리 글자 추출·구글 렌즈가 없는 폰용.

const VER = '5.1.1';
let lib = null, worker = null, onLog = null;

function loadLib() {
  if (window.Tesseract) return Promise.resolve();
  return lib ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = `https://cdn.jsdelivr.net/npm/tesseract.js@${VER}/dist/tesseract.min.js`;
    s.onload = ok;
    s.onerror = () => { lib = null; no(new Error('글자 읽기 도구를 못 받았어요 — 처음 한 번은 인터넷이 필요해요')); };
    document.head.appendChild(s);
  });
}

async function getWorker() {
  if (worker) return worker;
  await loadLib();
  worker = window.Tesseract.createWorker('kor', 1, { logger: m => onLog?.(m) }).then(async w => {
    await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    return w;
  }).catch(e => { worker = null; throw e; });
  return worker;
}

// 글자가 잘 읽히게: 흑백 + 명암 늘리기, 작은 사진은 키우고 너무 큰 사진은 줄인다
async function prep(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const long = Math.max(bmp.width, bmp.height);
  const k = long < 1400 ? 2 : long > 2600 ? 2600 / long : 1;
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  let lo = 255, hi = 0;
  const g = new Uint8ClampedArray(d.length / 4);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000; g[j] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = Math.max(1, hi - lo);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = (g[j] - lo) * 255 / span; d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(im, 0, 0);
  return c;
}

// 사진들 → 글 (사진마다 이어 붙임). progress(메시지)
export async function readPhotos(files, progress = () => {}) {
  const out = [];
  onLog = m => {
    if (m.status === 'recognizing text') progress(`글자 읽는 중 ${out.length + 1}/${files.length} · ${Math.round(m.progress * 100)}%`);
    else if (/load|initializ/i.test(m.status || '')) progress('처음 한 번 글자 데이터 받는 중… (조금 걸려요)');
  };
  progress('글자 읽기 준비 중…');
  const w = await getWorker();
  for (const f of files) {
    const c = await prep(f);
    const { data } = await w.recognize(c);
    out.push(data.text || '');
  }
  onLog = null;
  return out.join('\n');
}
