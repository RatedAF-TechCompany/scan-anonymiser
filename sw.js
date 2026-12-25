/* Scan Anonymiser service worker: makes the app work offline.
   It only ever caches and serves this folder's own files (same origin). It never fetches anything else and never sees your scans:
   pictures are opened from your device into page memory and are not requests. */
const CACHE = 'scan-anonymiser-iosfix-20261225';
const FILES = [
  "./",
  "./alltext.js",
  "./chat.js",
  "./classifier.js",
  "./drive.js",
  "./ev.js",
  "./gate.js",
  "./motion.css",
  "./motion.js",
  "./guides/anonymise-ultrasound-images.html",
  "./guides/guide.css",
  "./guides/remove-name-from-baby-scan.html",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-512.png",
  "./index.html",
  "./manifest.webmanifest",
  "./og-image.png",
  "./pdf-anonymiser.js",
  "./pixel-core.js",
  "./pixel-worker.js",
  "./robots.txt",
  "./s/index.html",
  "./share.js",
  "./sitemap.xml",
  "./v7-core.js",
  "./vendor/LICENSE-dicom-parser",
  "./vendor/LICENSE-gifenc",
  "./vendor/LICENSE-heic2any",
  "./vendor/LICENSE-jszip",
  "./vendor/LICENSE-mp4-muxer",
  "./vendor/LICENSE-tesseract.js",
  "./vendor/LICENSE-tesseract.js-core",
  "./vendor/dicomParser.min.js",
  "./vendor/fonts/Inter-Variable.woff2",
  "./vendor/fonts/NunitoSans-latin-ext.woff2",
  "./vendor/fonts/NunitoSans-latin.woff2",
  "./vendor/fonts/OFL-NunitoSans.txt",
  "./vendor/fonts/OFL.txt",
  "./vendor/gifenc.js",
  "./vendor/heic2any.min.js",
  "./vendor/jszip.min.js",
  "./vendor/lang/eng.traineddata.gz",
  "./vendor/mp4-muxer.js",
  "./vendor/tesseract-core/tesseract-core-lstm.wasm.js",
  "./vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js",
  "./vendor/tesseract.min.js",
  "./vendor/pdf/LICENSE-pdf-lib",
  "./vendor/pdf/LICENSE-pdfjs-dist",
  "./vendor/pdf/pdf-lib.min.js",
  "./vendor/pdf/pdf.min.js",
  "./vendor/pdf/pdf.worker.min.js",
  "./vendor/worker.min.js"
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('scan-anonymiser-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
function isImmutableAsset(pathname) {
  return pathname.includes('/vendor/') || pathname.includes('/icons/') || pathname.endsWith('/og-image.png');
}
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;          // only our own files
  const url = new URL(r.url);
  if (r.mode === 'navigate' && url.pathname === new URL(self.registration.scope).pathname + 's/') {   // share links (/s/#id): always the live page, the cached copy only offline
    e.respondWith(fetch(r, {cache: 'no-cache'}).catch(() => caches.match('./s/index.html').then(h => h || new Response('Offline. Reconnect and open the link again.', {status: 504, headers: {'Content-Type': 'text/plain'}}))));
    return;
  }
  // Network-first for HTML navigations and app JS/CSS/manifest so updates take effect immediately on refresh (especially iOS Safari).
  // Falls back to the offline cache when offline or if the network fails.
  if (r.mode === 'navigate' || !isImmutableAsset(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const res = await fetch(r, {cache: 'no-cache'});
        if (res && res.ok) c.put(r, res.clone()).catch(() => {});
        return res;
      } catch (err) {
        let hit = await c.match(r, {ignoreSearch: true});
        if (!hit && r.mode === 'navigate') {
          const scope = new URL(self.registration.scope).pathname;
          if (url.pathname === scope || url.pathname === scope + 'index.html') hit = await c.match('./index.html') || await c.match('./');
        }
        return hit || new Response('Offline, and this file is not in the app cache.', {status: 504, headers: {'Content-Type': 'text/plain'}});
      }
    })());
    return;
  }
  // Cache-first for large immutable vendor bundles, fonts, and icons.
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(r, {ignoreSearch: true});
    if (hit) return hit;
    try {
      const res = await fetch(r);
      if (res && res.ok) c.put(r, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      return new Response('Offline, and this file is not in the app cache.', {status: 504, headers: {'Content-Type': 'text/plain'}});
    }
  })());
});
