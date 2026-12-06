// オフラインでも開けるようにし、起動を速くする（データは IndexedDB にあるので、アプリの部品だけを手元に置く）
//  ・画面（index.html）：手元にあればすぐそれで開き、裏でネットの最新を取って置いておく（次に開くときから新しい版）
//  ・部品（assets/、名前に中身の印が入っている）：手元にあればそれ、なければネットから取って置いておく。
//    版を公開し直しても置き場は消さない（DuckDB 本体の約36MBを、公開のたびに取り直さないように）。
//    新しい版と1つ前の版のどちらでも使わない部品だけを片付ける（開いたままの古い画面が、後から部品を読み込めるように）
const VER = 'hs-v1'; // ビルドのときに版の印へ置きかえる（vite.config.ts）
const ASSETS = []; // ビルドのときに、この版の assets/ の一覧へ置きかえる（vite.config.ts）
const SHELL = 'hs-shell', PARTS = 'hs-assets', META = './__assets-meta.json';
const name = (u) => new URL(u, location.href).pathname.split('/assets/')[1];

// 入れるとき：画面と、この版の部品のうち wasm 以外（数MB）を先に取っておく。開いたままの画面が後から部品を読み込んでも、
// 公開し直してサーバーから古い部品が消えていても困らないように。wasm（約36〜41MB）は端末が使う1つだけを、使うときに取る
self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([
    caches.open(SHELL).then((c) => c.addAll(['./', './manifest.webmanifest', './icon-192.png'])),
    caches.open(PARTS).then(async (c) => {
      for (const n of ASSETS.filter((x) => !x.endsWith('.wasm'))) if (!(await c.match('./assets/' + n))) await c.add('./assets/' + n).catch(() => undefined);
    }),
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // 以前の作り（版ごとの置き場 hs-xxxx）を片付ける
    for (const k of await caches.keys()) if (k !== SHELL && k !== PARTS) await caches.delete(k);
    // 部品：この版と1つ前の版の一覧に無いものを片付ける
    const c = await caches.open(PARTS);
    const old = await c.match(META).then((r) => (r ? r.json() : { ver: '', cur: [] })).catch(() => ({ ver: '', cur: [] }));
    const prev = old.ver === VER ? old.prev ?? [] : old.cur ?? [];
    const keep = new Set([...ASSETS, ...prev]);
    if (ASSETS.length) for (const req of await c.keys()) { const n = name(req.url); if (n && !keep.has(n)) await c.delete(req); }
    await c.put(META, new Response(JSON.stringify({ ver: VER, cur: ASSETS, prev }), { headers: { 'content-type': 'application/json' } }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    const net = fetch(req).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(SHELL).then((c) => c.put('./', cp)); } return r; });
    e.waitUntil(net.catch(() => undefined));
    e.respondWith(caches.open(SHELL).then((c) => c.match('./')).then((hit) => hit || net));
    return;
  }
  if (new URL(req.url).pathname.includes('/assets/')) {
    e.respondWith(caches.open(PARTS).then((c) => c.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok) { const cp = r.clone(); c.put(req, cp); }
      return r;
    }))));
  }
});
