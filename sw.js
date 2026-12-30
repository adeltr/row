const CACHE_NAME = 'allin-v7';
const SHELL_ASSETS = [
  '/',
  '/manifest.json',
  '/favicon.svg',
  '/topbar.js',
  '/time-blocking.js',
  '/fonts/inter-latin-wght.woff2',
  '/index.html',
  '/health.html',
  '/gym.html',
  '/finance.html',
  '/library.html',
  '/po-water.html',
  '/auth.html',
  '/css/ios.css',
  '/css/pages/auth.css',
  '/css/pages/finance.css',
  '/css/pages/gym.css',
  '/css/pages/health.css',
  '/css/pages/index.css',
  '/css/pages/library.css',
  '/css/pages/po-water.css',
  '/js/auth.js',
  '/js/bottom-nav.js',
  '/js/cardio-data.js',
  '/js/cashflow-data.js',
  '/js/config.js',
  '/js/finance-data.js',
  '/js/financial-advisor.js',
  '/js/goals-data.js',
  '/js/gym-data.js',
  '/js/habits-data.js',
  '/js/ios-ui.js',
  '/js/library-data.js',
  '/js/local-cache.js',
  '/js/nutrition-data.js',
  '/js/objectives-data.js',
  '/js/programs-data.js',
  '/js/running-data.js',
  '/js/stack-data.js',
  '/js/stretching-data.js',
  '/js/supabase.js',
  '/js/today-card.js',
  '/js/tz.js',
  '/js/user-menu.js',
  '/js/water-data.js',
  '/js/workouts-data.js',
  '/js/pages/auth.js',
  '/js/pages/finance.js',
  '/js/pages/gym.js',
  '/js/pages/health.js',
  '/js/pages/index-2.js',
  '/js/pages/index.js',
  '/js/pages/library.js',
  '/js/pages/po-water.js',
  '/js/vendor/supabase.js',
  '/icons/logo-small.svg',
  '/icons/logo.svg'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(c => c.addAll(SHELL_ASSETS.map(u => new Request(u, { cache: 'reload' }))))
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
  const req = e.request;
  const url = new URL(req.url);

  // Données (Supabase, Open Food Facts, taux de change) et écritures : toujours le réseau.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // Fichiers de l'app : réponse immédiate depuis le cache, puis mise à jour en
  // arrière-plan. Une nouvelle version s'affiche donc à l'ouverture suivante.
  const fresh = fetch(req).then(resp => {
    if (resp && resp.status === 200 && resp.type === 'basic') {
      const clone = resp.clone();
      caches.open(CACHE_NAME).then(c => c.put(req, clone));
    }
    return resp;
  });
  e.respondWith(caches.match(req).then(cached => cached || fresh));
  e.waitUntil(fresh.catch(() => {}));
});
