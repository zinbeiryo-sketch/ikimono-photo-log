const CACHE_NAME = 'ikimono-log-v26';
const APP_FILES = ['./', './index.html', './styles.css', './app.js', './app-config.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './data/fish-jaf-2026-07-06.json', './data/traits.json'];

self.addEventListener('install', (event) => event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return; // 外部リソース（Google Maps等）はブラウザ標準の取得に任せる
  // ネットワーク優先：サーバーが動いている間は常に最新ファイルを取りに行き、失敗したときだけキャッシュを使う。
  // （以前のキャッシュ優先方式では、ファイルを差し替えても古い版が表示され続ける問題があった）
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response && response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)); }
      return response;
    }).catch(() => caches.match(event.request))
  );
});
