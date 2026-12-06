// 근무표 오프라인 캐시
// 화면 파일은 저장본을 바로 쓰고(빠르게 열림), data.js는 항상 최신을 먼저 받아요.
const VERSION = "shift-v22";
const SHELL = [
  "./", "index.html", "data.js", "holidays.js", "manifest.webmanifest",
  "icon-180.png", "icon-192.png", "icon-512.png",
  "fonts/Pretendard-Medium.woff2", "fonts/Pretendard-SemiBold.woff2", "fonts/Pretendard-Bold.woff2"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  const isData = url.pathname.endsWith("/data.js") || url.pathname.endsWith("/holidays.js");
  const isPage = req.mode === "navigate" || url.pathname.endsWith("/index.html");

  if (isData || isPage) {
    // 네트워크 우선 → 실패하면 저장본
    e.respondWith(
      fetch(req, { cache: "no-store" })
        .then(r => {
          if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(isPage ? "index.html" : req, copy)); }
          return r;
        })
        .catch(() => caches.match(isPage ? "index.html" : req, { ignoreSearch: true }))
    );
    return;
  }
  // 나머지(아이콘·글꼴): 저장본 우선
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return r;
    }))
  );
});
