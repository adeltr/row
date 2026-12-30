// =============================================================
// iOS-native bottom navigation + design system injection.
// Drop on any page with: <script src="js/bottom-nav.js" defer>
// Replaces topbar.js. Injects: fixed page header, fixed bottom
// tab bar, iOS CSS design system, haptic helper, theme toggle.
// =============================================================
(function () {
  'use strict';

  // ─── Page map ────────────────────────────────────────────────
  const PAGE_MAP = {
    'index.html':   { name: 'Routine',   active: 'goals'   },
    '':             { name: 'Routine',   active: 'goals'   },
    'health.html':  { name: 'Santé',     active: 'intake'  },
    'gym.html':     { name: 'Gym',       active: 'gym'     },
    'finance.html': { name: 'Finances',  active: 'finance' },
    'library.html': { name: 'Lecture',   active: 'library' },
    'focus.html':   { name: 'Focus',     active: 'focus'   },
    'bilan.html':   { name: 'Bilan',     active: 'bilan'   },
  };

  const filename   = location.pathname.split('/').pop() || 'index.html';
  const page       = PAGE_MAP[filename] || { name: 'All In', active: '' };
  const isAuthPage = filename === 'auth.html' || filename === 'po-water.html';

  // Le style vit dans css/ios.css (chargé par chaque page, sans flash).

  // ─── Greeting ────────────────────────────────────────────────
  // Heure et date affichées dans le fuseau de l'app (America/Toronto)
  function greeting() {
    const h = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }).format(new Date()), 10);
    if (h < 5) return 'Bonne nuit';
    if (h < 12) return 'Bonjour';
    if (h < 18) return 'Bon après-midi';
    return 'Bonsoir';
  }

  function todayStr() {
    return new Date().toLocaleDateString('fr-CA', {
      weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Toronto'
    });
  }

  // ─── Header HTML ─────────────────────────────────────────────
  // Barre compacte fixe (titre centré qui apparaît au défilement)
  // + grand titre iOS dans le flux de la page.
  function buildHeader() {
    return `
<header class="ios-page-header" id="ios-page-header">
  <div class="ios-header-row">
    <a href="index.html" class="ios-header-logo" aria-label="All In — accueil">
      <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" fill="none" stroke="#d4a853" stroke-width="2.8" stroke-linecap="round"/>
      </svg>
    </a>
    <span class="ios-header-title" aria-hidden="true">${page.name}</span>
    <div class="ios-header-actions">
      <a class="ios-header-btn${page.active === 'bilan' ? ' active' : ''}" href="bilan.html" aria-label="Bilan"${page.active === 'bilan' ? ' aria-current="page"' : ''}>${ICONS.bilan}</a>
      <div id="user-menu"></div>
      <button class="ios-header-btn" id="ios-theme-btn" aria-label="Changer de thème"></button>
    </div>
  </div>
</header>`.trim();
  }

  function buildLargeTitle() {
    return `
<div class="ios-large-title" id="ios-large-title">
  <div class="ios-lt-caption" id="ios-header-greeting">${greeting()} · ${todayStr()}</div>
  <h1 class="ios-lt-title">${page.name}</h1>
</div>`.trim();
  }

  // ─── Icônes de la barre d'onglets (style SF Symbols) ─────────
  // .fill = remplissage visible seulement sur l'onglet actif
  const ICONS = {
    bilan: `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect class="fill" x="4.500" y="14" width="4.600" height="9.500" rx="1.500"/><rect class="fill" x="11.700" y="9" width="4.600" height="14.500" rx="1.500"/><rect class="fill" x="18.900" y="4.500" width="4.600" height="19" rx="1.500"/><rect x="4.500" y="14" width="4.600" height="9.500" rx="1.500"/><rect x="11.700" y="9" width="4.600" height="14.500" rx="1.500"/><rect x="18.900" y="4.500" width="4.600" height="19" rx="1.500"/></svg>`,
    focus: `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle class="fill" cx="14" cy="16" r="9"/><circle cx="14" cy="16" r="9"/><path d="M11.5 3.5h5M14 3.5V7M21 8.6l1.6-1.6"/><path class="on-fill" d="M14 11.5V16l3 2"/></svg>`,
    goals: `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle class="fill" cx="14" cy="14" r="10.5"/><circle cx="14" cy="14" r="10.5"/><path class="on-fill" d="M9.4 14.4l3.2 3.2 6.2-6.8"/></svg>`,
    intake: `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path class="fill" d="M14 24.5c-5.2 0-9-4.3-9-9.6 0-4.6 3-7.6 6.3-7.6 1.2 0 2 .4 2.7.8.7-.4 1.5-.8 2.7-.8 3.3 0 6.3 3 6.3 7.6 0 5.3-3.8 9.6-9 9.6z"/><path d="M14 24.5c-5.2 0-9-4.3-9-9.6 0-4.6 3-7.6 6.3-7.6 1.2 0 2 .4 2.7.8.7-.4 1.5-.8 2.7-.8 3.3 0 6.3 3 6.3 7.6 0 5.3-3.8 9.6-9 9.6z"/><path d="M14 8.1c0-2.4 1.2-4.2 3.6-4.8"/></svg>`,
    gym: `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect class="fill" x="5.5" y="8" width="4" height="12" rx="1.6"/><rect class="fill" x="18.5" y="8" width="4" height="12" rx="1.6"/><rect x="5.5" y="8" width="4" height="12" rx="1.6"/><rect x="18.5" y="8" width="4" height="12" rx="1.6"/><path d="M2.5 11v6M25.5 11v6M9.5 14h9"/></svg>`,
    finance: `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect class="fill" x="3.5" y="7" width="21" height="15.5" rx="3.2"/><rect x="3.5" y="7" width="21" height="15.5" rx="3.2"/><path class="on-fill" d="M3.5 11.5h21"/><path class="on-fill" d="M18 16.8h3"/><path d="M7.5 7l9.5-3.2 1.4 3.2"/></svg>`,
    library: `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path class="fill" d="M14 7.2C11.5 5.3 7.8 4.8 3.8 5.4v15.4c4-.6 7.7-.1 10.2 1.8 2.5-1.9 6.2-2.4 10.2-1.8V5.4c-4-.6-7.7-.1-10.2 1.8z"/><path d="M14 7.2C11.5 5.3 7.8 4.8 3.8 5.4v15.4c4-.6 7.7-.1 10.2 1.8 2.5-1.9 6.2-2.4 10.2-1.8V5.4c-4-.6-7.7-.1-10.2 1.8z"/><path class="on-fill" d="M14 7.2v15.4"/></svg>`,
  };

  // ─── Bottom nav HTML ─────────────────────────────────────────
  function buildBottomNav() {
    const tabs = [
      { href: 'index.html',   key: 'goals',   label: 'Routine'  },
      { href: 'health.html',  key: 'intake',  label: 'Santé'    },
      { href: 'gym.html',     key: 'gym',     label: 'Gym'      },
      { href: 'finance.html', key: 'finance', label: 'Finances' },
      { href: 'focus.html',   key: 'focus',   label: 'Focus'    },
      { href: 'library.html', key: 'library', label: 'Lecture'  },
    ];
    const items = tabs.map(t => `
  <a href="${t.href}" class="ios-nav-item${page.active === t.key ? ' active' : ''}" aria-label="${t.label}" aria-current="${page.active === t.key ? 'page' : 'false'}">
    <span class="ios-nav-icon" aria-hidden="true">${ICONS[t.key]}</span>
    <span class="ios-nav-label">${t.label}</span>
  </a>`).join('');
    return `<nav class="ios-bottom-nav" id="ios-bottom-nav" role="navigation" aria-label="Navigation principale">${items}\n</nav>`;
  }

  // ─── Inject ───────────────────────────────────────────────────
  document.documentElement.dataset.page = page.active;

  function inject() {
    if (document.getElementById('ios-page-header')) return;
    if (isAuthPage) return; // pages sans navigation

    // 1. Barre du haut + grand titre
    const headerWrap = document.createElement('div');
    headerWrap.innerHTML = buildHeader();
    document.body.insertBefore(headerWrap.firstChild, document.body.firstChild);
    const ltWrap = document.createElement('div');
    ltWrap.innerHTML = buildLargeTitle();
    const header = document.getElementById('ios-page-header');
    header.after(ltWrap.firstChild);
    // Au-delà du téléphone, le titre s'aligne sur la colonne de contenu de la page
    const col = document.querySelector('main, .shell, .po-shell, .page');
    const alignTitle = () => {
      const lt = document.getElementById('ios-large-title');
      if (!col || !lt) return;
      if (innerWidth <= 640) { lt.style.margin = lt.style.maxWidth = ''; return; }
      const edge = col.getBoundingClientRect().left + parseFloat(getComputedStyle(col).paddingLeft);
      lt.style.maxWidth = 'none';
      lt.style.margin = `0 0 0 ${Math.max(0, edge - document.body.getBoundingClientRect().left - parseFloat(getComputedStyle(document.body).paddingLeft) - parseFloat(getComputedStyle(lt).paddingLeft) + 4)}px`;
    };
    alignTitle();
    window.addEventListener('resize', alignTitle, { passive: true });

    // 2. Un seul #user-menu : celui de la barre du haut
    document.querySelectorAll('#user-menu').forEach(el => {
      if (!el.closest('#ios-page-header')) el.remove();
    });

    // 3. Barre d'onglets
    const navWrap = document.createElement('div');
    navWrap.innerHTML = buildBottomNav();
    document.body.appendChild(navWrap.firstChild);
    // Sur téléphone la barre défile : l'onglet actif est amené au centre
    const nav = document.getElementById('ios-bottom-nav'), on = nav.querySelector('.active');
    if (on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }

  // ─── Toast discret (exposé globalement : window.allinToast) ──
  window.allinToast = function (msg, kind) {
    let t = document.getElementById('allin-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'allin-toast';
      t.setAttribute('role', 'status');
      t.setAttribute('aria-live', 'polite');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = 'show' + (kind === 'error' ? ' error' : '');
    clearTimeout(t._h);
    t._h = setTimeout(() => { t.className = kind === 'error' ? 'error' : ''; }, kind === 'error' ? 4000 : 2200);
  };

  // ─── Clavier numérique sur mobile pour tous les champs nombre ─
  function enhanceNumberInputs(root) {
    (root || document).querySelectorAll('input[type="number"]:not([inputmode])').forEach(inp => {
      const step = inp.getAttribute('step');
      inp.setAttribute('inputmode', step && !/^\d+$/.test(step) ? 'decimal' : (step ? 'numeric' : 'decimal'));
    });
  }
  function watchNumberInputs() {
    enhanceNumberInputs(document);
    let pending = false;
    new MutationObserver(() => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; enhanceNumberInputs(document); });
    }).observe(document.body, { childList: true, subtree: true });
  }

  // ─── Haptic (exposed globally) ───────────────────────────────
  // Android : Vibration API. iPhone (Safari 17.4+) : pas de Vibration API,
  // mais basculer un <input switch> déclenche le retour haptique système.
  let _iosSwitch = null;
  function iosHaptic() {
    try {
      if (!_iosSwitch) {
        const label = document.createElement('label');
        label.setAttribute('aria-hidden', 'true');
        label.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('switch', '');
        input.tabIndex = -1;
        label.appendChild(input);
        document.body.appendChild(label);
        _iosSwitch = label;
      }
      _iosSwitch.click();
    } catch (_) {}
  }
  const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.haptic = function (style) {
    if (navigator.vibrate) {
      const patterns = { light: 10, medium: 20, heavy: 30, success: [10, 50, 10] };
      navigator.vibrate(patterns[style] || 10);
    } else if (IS_IOS) {
      iosHaptic();
      if (style === 'success') setTimeout(iosHaptic, 90);
    }
  };

  // ─── Theme ───────────────────────────────────────────────────
  function getTheme() {
    return localStorage.getItem('theme:preference') || 'dark';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme:preference', theme);

    const btn = document.getElementById('ios-theme-btn');
    if (btn) {
      btn.innerHTML = theme === 'dark'
        ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
        : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.content = theme === 'dark' ? '#080d16' : '#e9eef6';
  }

  function setupTheme() {
    applyTheme(getTheme());
    document.addEventListener('click', function (e) {
      if (e.target.closest('#ios-theme-btn')) {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        applyTheme(current === 'dark' ? 'light' : 'dark');
        window.haptic('light');
      }
    });
  }

  // ─── Modal scroll lock ────────────────────────────────────────
  function startModalLock() {
    const SELECTORS = [
      '.modal-bg', '.po-modal-bg', '.wt-overlay', '.wt-viewer',
      '.wt-cam', '.bottom-sheet-backdrop', '.ob-overlay', '.stch-modal-overlay'
    ];

    function anyOpen() {
      for (const sel of SELECTORS) {
        for (const el of document.querySelectorAll(sel)) {
          const c = el.classList;
          if (c.contains('show') || c.contains('is-open') || c.contains('open')) {
            if (!el.classList.contains('ob-hidden')) return true;
          }
        }
      }
      return false;
    }

    function sync() {
      const locked = anyOpen();
      document.body.classList.toggle('ios-scroll-lock',    locked);
      document.body.classList.toggle('topbar-modal-open', locked); // backward compat
    }

    // Regroupé par image : les pages changent beaucoup de classes (minuteurs…)
    let queued = false;
    const schedule = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; sync(); });
    };
    new MutationObserver(schedule).observe(document.body, {
      attributes: true, attributeFilter: ['class'], subtree: true
    });
    sync();
  }

  // ─── Gesture lock (prevent pinch-zoom & double-tap zoom) ─────
  function lockGestures() {
    function block(e) { e.preventDefault(); }
    document.addEventListener('gesturestart',  block, { passive: false });
    document.addEventListener('gesturechange', block, { passive: false });
    document.addEventListener('gestureend',    block, { passive: false });

    let lastTouch = 0;
    // Double-tap zoom bloqué hors des contrôles : les boutons (+/−, coches…)
    // gardent les tapes rapides (touch-action: manipulation suffit pour eux).
    document.addEventListener('touchend', (e) => {
      const now = Date.now();
      const onControl = e.target.closest && e.target.closest('button, a, input, select, textarea, label, [role="button"], [onclick]');
      if (!onControl && now - lastTouch <= 300) e.preventDefault();
      lastTouch = now;
    }, { passive: false });
  }

  // ─── Nav tap animation ────────────────────────────────────────
  function setupNavInteractions() {
    document.querySelectorAll('.ios-nav-item').forEach(item => {
      item.addEventListener('click', () => window.haptic('light'));
    });
  }

  // ─── Header collapse on scroll ───────────────────────────────
  function setupHeaderCollapse() {
    const header = document.getElementById('ios-page-header');
    if (!header) return;
    const lt = document.getElementById('ios-large-title');
    const collapseAt = () => (lt ? lt.offsetTop + lt.offsetHeight - header.offsetHeight - 4 : 40);
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          header.classList.toggle('collapsed', window.scrollY > collapseAt());
          ticking = false;
        });
        ticking = true;
      }
    }, { passive: true });
  }

  // ─── rowprogress backward compat ─────────────────────────────
  window.addEventListener('rowprogress', function () {
    // Bottom nav doesn't display counts, but the event contract is preserved
    // so page module scripts continue to fire it without errors.
  });

  // ─── Photo de fond : léger décalage avec la souris ───────────
  function setupParallax() {
    if (!matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
    let queued = false, x = 0, y = 0;
    window.addEventListener('pointermove', e => {
      x = e.clientX / innerWidth - .5; y = e.clientY / innerHeight - .5;
      if (queued) return; queued = true;
      requestAnimationFrame(() => { queued = false; const s = document.documentElement.style; s.setProperty('--mx', x.toFixed(3)); s.setProperty('--my', y.toFixed(3)); });
    }, { passive: true });
  }

  // ─── Boot ────────────────────────────────────────────────────
  function boot() {
    inject();
    setupTheme();
    lockGestures();
    startModalLock();
    setupParallax();
    try { watchNumberInputs(); } catch (e) { /* non bloquant */ }
    if (!isAuthPage) { setupNavInteractions(); setupHeaderCollapse(); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
