// ── Carte « Aujourd'hui » de l'accueil ─────────────────────────
// Calories, protéines, habitudes, eau, poids, séance.
// Affiche tout de suite le dernier état connu du jour, puis rafraîchit.
// Une donnée absente reste « — » : aucun chiffre inventé.
import * as TZ from './tz.js';
import * as Nut from './nutrition-data.js';
import * as Water from './water-data.js';
import { loadHabits, loadHabitLogs } from './habits-data.js';
import { getActiveProgram } from './programs-data.js';
import { readCache, writeCache } from './local-cache.js';
import { countUp, scrubAttr } from './ios-ui.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const int = v => Math.round(v).toLocaleString('fr-CA');
const kg = v => Number(v).toLocaleString('fr-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const RINGS = [
  { key: 'kcal',   r: 52, color: 'var(--accent-pink)',  label: 'Calories' },
  { key: 'prot',   r: 40, color: 'var(--accent-green)', label: 'Protéines' },
  { key: 'habits', r: 28, color: 'var(--accent-teal)',  label: 'Habitudes' },
];

async function fetchToday(date) {
  const ok = p => p.then(v => ({ v }), err => { console.error('Aujourd’hui :', err); return { err }; });
  const [prof, meals, act, weigh, habits, hlogs, water, prog] = await Promise.all([
    ok(Nut.loadProfile()), ok(Nut.loadDailyLogs(date)), ok(Nut.loadActivityKcal(date)), ok(Nut.loadWeighIns(60)),
    ok(loadHabits()), ok(loadHabitLogs(date, date)), ok(Water.loadDay(date)), ok(getActiveProgram()),
  ]);
  // Même ajustement du dimanche que l'onglet Nutrition, pour afficher la même cible
  if (prof.v && weigh.v && Nut.isProfileComplete(prof.v)) {
    prof.v = await Nut.runWeeklyAdaptiveCheck(prof.v, weigh.v).catch(() => null) || prof.v;
  }
  const d = { date, failed: [prof, meals, weigh, habits, hlogs, water].some(x => x.err) };

  if (meals.v) {
    const sum = k => meals.v.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const a = act.v || { gym: 0, run: 0, swim: 0 };
    const target = prof.v ? Nut.computeDailyTargets(prof.v, a.gym + a.run + a.swim).calories : null;
    d.kcal = { done: sum('calories'), goal: target };
    d.prot = { done: sum('protein_g'), goal: Nut.PROTEIN_FIXED_G };
  }
  if (habits.v && hlogs.v) {
    const on = habits.v.filter(h => h.active);
    const done = new Set(hlogs.v.filter(l => l.completed).map(l => l.habit_id));
    d.habits = { done: on.filter(h => done.has(h.id)).length, goal: on.length };
  }
  if (water.v) d.water = { ...water.v };
  if (weigh.v && weigh.v.length) {
    const w = weigh.v, trend = Nut.weightTrendPerDay(w.filter(x => x.date >= TZ.addDays(date, -27)));
    d.weight = { kg: w[w.length - 1].kg, date: w[w.length - 1].date, perWeek: trend == null ? null : trend * 7,
      goal: Number(prof.v?.goal_weight_kg) || null, pts: w.slice(-20).map(x => ({ d: x.date, k: x.kg })) };
  } else if (weigh.v) d.weight = null;
  if (!prog.err) {
    const p = prog.v;
    d.session = !p ? { title: 'Libre', sub: 'Sans programme' }
      : p.todaySession ? { title: p.todaySession.name, sub: p.program?.name || 'Programme' }
      : { title: 'Repos', sub: p.todaySchedule?.rest_label || p.program?.name || 'Aucune séance prévue' };
  }
  return d;
}

function shell(root) {
  root.innerHTML = `
    <div class="tdy-main" data-go="nutrition" role="link" tabindex="0" aria-label="Voir la nutrition du jour">
      <svg class="tdy-rings" viewBox="0 0 120 120" aria-hidden="true">
        ${RINGS.map(r => `<circle cx="60" cy="60" r="${r.r}" class="tdy-track" style="stroke:${r.color}"/>
        <circle cx="60" cy="60" r="${r.r}" class="tdy-arc" data-ring="${r.key}" pathLength="100" style="stroke:${r.color}"/>`).join('')}
      </svg>
      <div class="tdy-legend">
        ${RINGS.map(r => `<div class="tdy-leg"><div class="tdy-leg-lab" style="color:${r.color}">${r.label}</div>
          <div class="tdy-leg-val"><span data-num="${r.key}">—</span><span class="tdy-leg-goal" data-goal="${r.key}"></span></div></div>`).join('')}
      </div>
    </div>
    <div class="tdy-tiles">
      <button type="button" class="tdy-tile" data-go="water"><span class="tdy-t-lab">Eau</span><span class="tdy-t-val" data-t="water">—</span><span class="tdy-t-sub" data-s="water"></span></button>
      <button type="button" class="tdy-tile" data-go="nutrition"><span class="tdy-t-lab">Poids</span><span class="tdy-t-val" data-t="weight">—</span><span class="tdy-t-sub" data-s="weight"></span></button>
      <button type="button" class="tdy-tile" data-go="gym"><span class="tdy-t-lab">Séance</span><span class="tdy-t-val sm" data-t="session">—</span><span class="tdy-t-sub" data-s="session"></span></button>
    </div>
    <div class="tdy-spark" data-spark></div>
    <div class="tdy-foot" data-foot></div>`;
  root.querySelectorAll('[data-go]').forEach(el => {
    const go = () => {
      window.haptic?.('light');
      const to = el.dataset.go;
      if (to === 'gym') { location.href = 'gym.html'; return; }
      localStorage.setItem('intake:active_tab', to);
      location.href = 'health.html';
    };
    el.addEventListener('click', go);
    el.addEventListener('keydown', e => { if (e.target === el && el.tagName !== 'BUTTON' && e.key === 'Enter') go(); });
  });
}

const UNIT = { bottle: ['bouteille', 'bouteilles'], glass: ['verre', 'verres'], oz: ['oz', 'oz'], ml: ['ml', 'ml'] };

function paint(root, d) {
  root.classList.remove('loading');
  const q = s => root.querySelector(s);
  RINGS.forEach(({ key }) => {
    const v = d[key];
    const pct = v && v.goal ? Math.min(100, v.done / v.goal * 100) : 0;
    const arc = q(`[data-ring="${key}"]`);
    arc.style.strokeDasharray = `${pct} 100`;
    arc.style.opacity = pct > 0 ? 1 : 0;
    const num = q(`[data-num="${key}"]`);
    if (v) countUp(num, Math.round(v.done), int); else { delete num.dataset.v; num.textContent = '—'; }
    q(`[data-goal="${key}"]`).textContent = !v ? ''
      : key === 'kcal' ? (v.goal ? ` / ${int(v.goal)} kcal` : ' kcal · profil à compléter')
      : key === 'prot' ? ` / ${v.goal} g` : ` / ${v.goal}`;
  });
  const set = (k, val, sub) => { q(`[data-t="${k}"]`).textContent = val; q(`[data-s="${k}"]`).textContent = sub || ''; };

  if (d.water) {
    const u = UNIT[d.water.unit] || UNIT.bottle;
    set('water', d.water.goal ? `${d.water.count}/${d.water.goal}` : String(d.water.count), u[d.water.count > 1 || d.water.goal > 1 ? 1 : 0]);
  } else set('water', '—', '');

  if (d.weight) {
    const t = d.weight.perWeek;
    set('weight', kg(d.weight.kg) + ' kg', t == null ? TZ.fmtFr(d.weight.date, { day: 'numeric', month: 'short' })
      : (t < 0 ? '−' : '+') + Math.abs(t).toLocaleString('fr-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' kg/sem.');
  } else set('weight', '—', d.weight === null ? 'Ajoute une pesée' : '');
  q('[data-spark]').innerHTML = d.weight && d.weight.pts.length > 2 ? spark(d.weight) : '';

  if (d.session) set('session', d.session.title, d.session.sub); else set('session', '—', '');
}

function spark({ pts, goal }) {
  const W = 320, H = 56, P = 6;
  const ks = pts.map(p => p.k), lo = Math.min(...ks), hi = Math.max(...ks), rg = Math.max(0.6, hi - lo);
  const span = Math.max(1, TZ.diffDays(pts[0].d, pts[pts.length - 1].d));
  const c = pts.map(p => ({
    x: +(P + TZ.diffDays(pts[0].d, p.d) / span * (W - 2 * P)).toFixed(1),
    y: +(P + (1 - (p.k - lo) / rg) * (H - 2 * P)).toFixed(1),
    t: `${TZ.fmtFr(p.d, { day: 'numeric', month: 'short' })} · ${kg(p.k)} kg`,
  }));
  const last = c[c.length - 1];
  return `<div class="tdy-spark-lab"><span>Poids, ${pts.length} dernières pesées</span>${goal ? `<span>Objectif ${esc(goal)} kg</span>` : ''}</div>
    <svg viewBox="0 0 ${W} ${H}" ${scrubAttr(c)} role="img" aria-label="Évolution du poids">
      <polyline points="${c.map(p => p.x + ',' + p.y).join(' ')}" fill="none" stroke="var(--tint)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${last.x}" cy="${last.y}" r="3.6" fill="var(--tint)"/></svg>`;
}

/** Monte la carte ; renvoie une fonction de rafraîchissement. */
export function mountTodayCard(root, { uid, getDate }) {
  shell(root);
  const cached = readCache(uid, 'today');
  let shown = null;
  if (cached && cached.data && cached.data.date === getDate()) { shown = cached; paint(root, cached.data); }
  let seq = 0;
  async function refresh() {
    const my = ++seq;
    const d = await fetchToday(getDate());
    if (my !== seq) return;
    const foot = root.querySelector('[data-foot]');
    if (d.failed && shown) {
      // On garde le dernier état connu et on le dit.
      const t = TZ.nowParts(new Date(shown.at));
      foot.textContent = `Connexion impossible · données de ${t.hour} h ${String(t.minute).padStart(2, '0')}`;
      return;
    }
    foot.textContent = d.failed ? 'Certaines données n’ont pas pu être chargées.' : '';
    paint(root, d);
    if (!d.failed) { writeCache(uid, 'today', d); shown = { at: Date.now(), data: d }; }
  }
  refresh();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  return refresh;
}
