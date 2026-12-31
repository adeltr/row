const CACHE_NAME = 'allin-v18';
const SHELL_ASSETS = [
  '/',
  '/manifest.json',
  '/favicon.svg',
  '/topbar.js',
  '/time-blocking.js',
  '/fonts/manrope-latin-wght.woff2',
  '/img/fond.jpg',
  '/icons/apple-touch-icon.png',
  '/index.html',
  '/health.html',
  '/gym.html',
  '/bilan.html',
  '/finance.html',
  '/focus.html',
  '/library.html',
  '/po-water.html',
  '/auth.html',
  '/css/feuille.css',
  '/css/glass.css',
  '/css/ios.css',
  '/css/pages/auth.css',
  '/css/pages/bilan.css',
  '/css/pages/finance.css',
  '/css/pages/focus.css',
  '/css/pages/gym.css',
  '/css/pages/health.css',
  '/css/pages/index.css',
  '/css/pages/library.css',
  '/css/pages/po-water.css',
  '/js/auth.js',
  '/js/bilan-data.js',
  '/js/bottom-nav.js',
  '/js/cardio-data.js',
  '/js/cashflow-data.js',
  '/js/config.js',
  '/js/finance-data.js',
  '/js/financial-advisor.js',
  '/js/focus-data.js',
  '/js/goals-data.js',
  '/js/gym-data.js',
  '/js/habits-data.js',
  '/js/ios-ui.js',
  '/js/library-data.js',
  '/js/local-cache.js',
  '/js/bilan-stats.js',
  '/js/feuille.js',
  '/js/saisie-data.js',
  '/js/saisie-ui.js',
  '/js/import-csv.js',
  '/js/import-ui.js',
  '/js/releve-pdf.js',
  '/js/taux.js',
  '/js/releve-ui.js',
  '/js/nutrition-data.js',
  '/js/objectives-data.js',
  '/js/photo-fond.js',
  '/js/programs-data.js',
  '/js/running-data.js',
  '/js/stack-data.js',
  '/js/stretching-data.js',
  '/js/supabase.js',
  '/js/today-card.js',
  '/js/tz.js',
  '/js/user-menu.js',
  '/js/vision-data.js',
  '/js/vision-ui.js',
  '/js/water-data.js',
  '/js/workouts-data.js',
  '/js/pages/auth.js',
  '/js/pages/bilan.js',
  '/js/pages/finance.js',
  '/js/pages/focus.js',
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

  // Fichiers de l'app : réseau d'abord, pour qu'un déploiement soit visible dès le
  // rechargement suivant. Cache en secours hors ligne, ou si le réseau dépasse 2,5 s.
  const fresh = fetch(req).then(resp => {
    if (resp && resp.status === 200 && resp.type === 'basic') {
      const clone = resp.clone();
      caches.open(CACHE_NAME).then(c => c.put(req, clone));
    }
    return resp;
  });
  const cached = () => caches.match(req, { ignoreSearch: true });
  const slow = new Promise(r => setTimeout(r, 2500)).then(cached).then(c => c || fresh);
  e.respondWith(Promise.race([fresh, slow]).catch(async () => (await cached()) || Response.error()));
  e.waitUntil(fresh.catch(() => {}));
});
