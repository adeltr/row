const CACHE_NAME = 'allin-v9';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/health.html',
  '/gym.html',
  '/finance.html',
  '/library.html',
  '/focus.html',
  '/po-water.html',
  '/auth.html',
  '/topbar.js',
  '/time-blocking.js',
  '/manifest.json',
  '/favicon.svg',
  '/icons/apple-touch-icon.png',
  '/icons/logo.svg',
  '/icons/logo-small.svg',
  '/js/auth.js',
  '/js/bottom-nav.js',
  '/js/cardio-data.js',
  '/js/tz.js',
  '/js/config.js',
  '/js/finance-data.js',
  '/js/focus-data.js',
  '/js/goals-data.js',
  '/js/gym-data.js',
  '/js/habits-data.js',
  '/js/nutrition-data.js',
  '/js/objectives-data.js',
  '/js/programs-data.js',
  '/js/running-data.js',
  '/js/stack-data.js',
  '/js/stretching-data.js',
  '/js/supabase.js',
  '/js/user-menu.js',
  '/js/water-data.js',
  '/js/workouts-data.js'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(c => c.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = e.request.url;

  // Never intercept: Supabase API, Google Fonts, ESM CDN, non-GET
  if (
    url.includes('supabase.co') ||
    url.includes('fonts.googleapis.com') ||
    url.includes('fonts.gstatic.com') ||
    url.includes('esm.sh') ||
    url.includes('openfoodfacts.org') ||
    e.request.method !== 'GET'
  ) {
    e.respondWith(fetch(e.request));
    return;
  }

  // Réseau d'abord pour la même origine (HTML / JS / CSS) : un déploiement
  // Vercel est visible dès le rechargement suivant. Avant, le cache-first
  // servait indéfiniment d'anciens fichiers (« améliorations partiellement
  // appliquées »). Le cache ne sert plus que de secours hors ligne.
  const sameOrigin = new URL(url).origin === self.location.origin;
  if (sameOrigin) {
    e.respondWith(
      fetch(e.request).then(resp => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
        }
        return resp;
      }).catch(() => caches.match(e.request).then(c => c || caches.match('/index.html')))
    );
    return;
  }

  // Autres origines : cache-first
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request))
  );
});
