"use strict";
// Bump CACHE when shipping changes so installed copies refresh.
const CACHE = "polaroid-studio-v2";
const CORE = [
  "./",
  "index.html",
  "app.js",
  "styles.css",
  "favicon.svg",
  "manifest.webmanifest",
  "presets/manifest.json",
  "presets/agfa-vista-200.cube",
  "presets/cinestill-800t.cube",
  "presets/fuji-neopan-acros-100.cube",
  "presets/fuji-pro-400h.cube",
  "presets/fuji-superia-200.cube",
  "presets/fuji-superia-reala-100.cube",
  "presets/fuji-superia-xtra-800.cube",
  "presets/fuji-velvia-100.cube",
  "presets/ilford-delta-100.cube",
  "presets/ilford-delta-3200.cube",
  "presets/ilford-hp5-400-v2.cube",
  "presets/ilford-hp5-plus-400.cube",
  "presets/kodak-ektar-100.cube",
  "presets/kodak-gold-200.cube",
  "presets/kodak-portra-160-nc.cube",
  "presets/kodak-portra-160-vc.cube",
  "presets/kodak-portra-400.cube",
  "presets/kodak-tri-x-400.cube",
  "presets/polaroid-px-680-cold.cube",
  "presets/polaroid-px-680-warm.cube",
  "presets/polaroid-px-70.cube",
  "presets/polaroid-time-zero-expired.cube"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const cacheable = event.request.method === "GET"
    && (url.origin === self.location.origin || url.hostname === "cdn.jsdelivr.net");
  if (!cacheable) return;
  event.respondWith(
    caches.match(event.request).then((hit) => hit || fetch(event.request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    })),
  );
});
