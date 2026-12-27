const CACHE = 'inbody3d-v24';
const IMG = [
  './assets/body-current.webp',
  './assets/body-2026-11-26.webp',
  './assets/body-goal.webp',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/moves/walk.webp',
  './assets/moves/postmeal.webp',
  './assets/moves/incline.webp',
  './assets/moves/bike.webp',
  './assets/moves/stairs.webp',
  './assets/moves/squat.webp',
  './assets/moves/legpress.webp',
  './assets/moves/lunge.webp',
  './assets/moves/pulldown.webp',
  './assets/moves/row.webp',
  './assets/moves/pushup.webp',
  './assets/moves/shoulderpress.webp',
  './assets/moves/plank.webp',
  './assets/moves/deadbug.webp',
  './assets/moves/fullbody.webp',
  './assets/moves/bridge.webp',
  './assets/moves/pullapart.webp',
  './assets/moves/carry.webp',
  './assets/moves/calf.webp',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(IMG))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== location.origin) return;

  // 이미지는 캐시 우선 (변경 시 CACHE 버전을 올립니다)
  if (/\.(png|jpg|jpeg|webp|svg|ico|mp4|webm)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      return res;
    })));
    return;
  }

  // HTML·JS·CSS·JSON은 항상 최신 우선, 오프라인일 때만 캐시
  e.respondWith(
    fetch(req, { cache: 'no-store' })
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
  );
});
