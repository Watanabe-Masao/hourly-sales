// オフラインでも開けるようにする（データは IndexedDB にあるので、アプリの部品だけを手元に置く）
//  ・画面（index.html）：まずネットから最新を取り、つながらなければ手元のもの
//  ・部品（assets/、名前に版の印が入っている）：手元にあればそれ、なければネットから取って置いておく
const VER = 'hs-v1'; // ビルドのときに版の印へ置きかえる（vite.config.ts）。新しい版になったら古い置き場は消す
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VER).then((c) => c.addAll(['./', './manifest.webmanifest', './icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VER).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => { const cp = r.clone(); caches.open(VER).then((c) => c.put('./', cp)); return r; })
      .catch(() => caches.match('./')));
    return;
  }
  if (new URL(req.url).pathname.includes('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok) { const cp = r.clone(); caches.open(VER).then((c) => c.put(req, cp)); }
      return r;
    })));
  }
});
