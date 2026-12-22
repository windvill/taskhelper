// 오프라인 지원: 앱 파일은 캐시해 두고, 새 버전이 있으면 다음 실행 때 반영.
const CACHE = 'fd-v28';
const FILES = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/store.js', 'js/rates.js', 'js/contact.js', 'js/plan.js', 'js/load.js', 'js/scanner.js', 'js/photo.js', 'js/photodb.js', 'js/camera.js', 'js/exif.js', 'js/listtext.js', 'js/ocrlocal.js', 'js/sync.js', 'js/cloud.js', 'js/xlsx.js', 'js/settle.js', 'js/ratebook.js', 'js/route.js', 'js/photopack.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/') || u.hostname.endsWith('tile.openstreetmap.org')) return; // 지도 그림은 캐시 안 함
  // 네트워크 우선, 안 되면 캐시 (현장에서 신호 약할 때 대비)
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      if (!u.search) caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' })) // 공유로 열 때(?share=list) 오프라인이어도 앱 화면
  );
});
