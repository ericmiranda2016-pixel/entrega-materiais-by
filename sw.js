/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
const CACHE_NAME = 'byd-entrega-v128';
const ASSETS = [
  './',
  './index.html',
  './icons.js',
  './util.js',
  './db.js',
  './app.js',
  './dicionario-zh.js',
  './relatorio-png.js',
  './cockpit.js',
  './frota.js',
  './estoque.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './fonts.css',
  './splash-flat.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);
  // Nunca intercepta Supabase, CDNs ou Google Sheets
  if (requestUrl.origin !== self.location.origin) return;

  // Network-first (ignora o cache HTTP de 10 min do navegador para
  // sempre baixar os arquivos atualizados), mas com teto: rede lenta
  // demais nao pode segurar a abertura se ja existe copia em cache.
  // Sem copia, espera a rede ate o fim (nunca inventa resposta).
  const NETWORK_TIMEOUT_MS = 5000;
  const network = fetch(event.request, { cache: 'no-store' })
    .then((response) => {
      if (response && response.status === 200 && response.type === 'basic') {
        const copy = response.clone();
        // waitUntil: o SW nao morre antes de gravar a copia nova.
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {}));
      }
      return response;
    });
  event.respondWith((async () => {
    const cached = await caches.match(event.request);
    try {
      if (!cached) return await network;
      return await Promise.race([
        network,
        new Promise((resolve) => setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS))
      ]);
    } catch (_) {
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        const fallback = await caches.match('./index.html');
        if (fallback) return fallback;
      }
      return Response.error();
    }
  })());
});