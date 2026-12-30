// ── Données de la page Bilan : lecture seule, chiffres réels uniquement ──
// Chaque source est chargée séparément : si l'une échoue, les autres s'affichent.
import { supabase } from './supabase.js';
import * as TZ from './tz.js';
import { loadVision } from './vision-data.js';
import { loadActivityKcal } from './nutrition-data.js';

const PAGE = 1000;
async function all(table, cols, build = q => q) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(supabase.from(table).select(cols)).range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
  }
}
const one = async (table) => { const { data, error } = await supabase.from(table).select('*').maybeSingle(); if (error) throw error; return data; };

// ── Muscles : déduits du nom de l'exercice (muscle principal seulement) ──
export const MUSCLES = { pecs: 'Pectoraux', epaules: 'Épaules', biceps: 'Biceps', triceps: 'Triceps', avantbras: 'Avant-bras', abdos: 'Abdos',
  dos: 'Dorsaux', trapezes: 'Trapèzes', lombaires: 'Lombaires', fessiers: 'Fessiers', quads: 'Quadriceps', ischios: 'Ischios', mollets: 'Mollets' };
const RULES = [
  ['mollets', /calf|calves|mollet/], ['ischios', /leg curl|hamstring|ischio|romanian|roumain|\brdl\b|stiff|nordic/],
  ['fessiers', /hip thrust|glute|fessier|kick ?back.*(leg|glute)|abduct/], ['quads', /squat|leg press|presse (à|a) cuisse|leg ext|lunge|fente|quad|hack|step.?up|pendulum/],
  ['avantbras', /wrist|forearm|avant.?bras|reverse curl|farmer/], ['triceps', /tricep|push ?down|skull|extension.*(triceps|nuque|overhead|corde)|overhead ext|dips?\b|close.?grip|kick ?back/],
  ['biceps', /curl|bicep/], ['abdos', /crunch|abs?\b|abdo|plank|gainage|leg raise|relev(é|e) de jambes|sit.?up|russian/],
  ['trapezes', /shrug|trap(è|e)ze|upright row/], ['epaules', /shoulder|(é|e)paule|lateral|lat(é|e)rale|overhead press|\bohp\b|military|militaire|arnold|rear delt|face ?pull|delt|front raise|oiseau/],
  ['dos', /row|rowing|pull.?up|chin.?up|pull.?down|lat\b|lats|traction|tirage|pull ?over/], ['lombaires', /deadlift|soulev(é|e) de terre|back ext|lombaire|good ?morning|hyperext/],
  ['pecs', /bench|chest|pec|fly|flye|(é|e)cart(é|e)|push.?up|pompe|développé|developpe|press/],
];
export function muscleOf(name) {
  const n = String(name || '').toLowerCase();
  const hit = RULES.find(([, re]) => re.test(n));
  return hit ? hit[0] : null;
}

const e1rm = (w, r) => r < 2 ? w : w * (1 + r / 30); // Epley, comme la page Gym

/** Séries normalisées : { date, name, muscle, weight (unité du profil), reps }. */
function flattenSets(logs, exById, units) {
  const out = [];
  logs.forEach(l => (Array.isArray(l.sets) ? l.sets : []).forEach(s => {
    const reps = Number(s.reps) || 0;
    if (!reps) return;
    const kg = Number(s.weight_kg) || 0;
    const weight = s.weight != null ? Number(s.weight) || 0 : units === 'lb' ? kg * 2.20462 : kg;
    const ex = exById[l.exercise_id];
    out.push({ date: l.date, name: ex ? ex.name : 'Exercice supprimé', muscle: muscleOf(ex && ex.name), weight, reps, e1: e1rm(weight, reps) });
  }));
  return out.sort((a, b) => a.date < b.date ? -1 : 1);
}

export const SPORTS = { muscu: 'Muscu', course: 'Course', natation: 'Natation', stretching: 'Stretching' };

/** Toutes les séances de sport, une ligne par séance. min = null si la durée n'a pas été saisie. */
function buildSessions(d) {
  const out = [];
  const byDay = {};
  d.sets.forEach(s => { (byDay[s.date] ||= { n: 0, vol: 0, names: new Set() }); byDay[s.date].n++; byDay[s.date].vol += s.weight * s.reps; byDay[s.date].names.add(s.name); });
  const gymDays = new Set();
  d.workouts.forEach(w => { gymDays.add(w.date); const x = byDay[w.date]; out.push({ sport: 'muscu', date: w.date, min: w.duration_min || null, title: w.session_name || 'Muscu', sets: x?.n || 0, vol: x?.vol || 0 }); });
  Object.entries(byDay).forEach(([date, x]) => { if (!gymDays.has(date)) out.push({ sport: 'muscu', date, min: null, title: [...x.names].slice(0, 2).join(', '), sets: x.n, vol: x.vol }); });
  d.runs.forEach(r => out.push({ sport: 'course', date: r.started_at, min: r.duration_sec / 60, km: Number(r.distance_km), pace: r.pace_sec_per_km || (r.distance_km > 0 ? r.duration_sec / r.distance_km : null), title: r.workout_kind || r.run_type || 'Course', raw: r }));
  d.swims.forEach(s => out.push({ sport: 'natation', date: s.date, min: s.duration_sec ? s.duration_sec / 60 : null, km: (s.total_distance_m || 0) / 1000, title: 'Natation', raw: s }));
  d.stretch.forEach(s => out.push({ sport: 'stretching', date: s.date, min: s.duration_min || null, title: 'Stretching' }));
  return out.sort((a, b) => a.date < b.date ? 1 : -1);
}

export async function loadBilan() {
  const today = TZ.todayStr();
  const y0 = today.slice(0, 4) + '-01-01';
  const since = [y0, TZ.addDays(today, -90)].sort()[0];          // l'année, et au moins 90 jours
  const d30 = TZ.addDays(today, -29);
  const missing = {};
  const get = async (key, p, empty = []) => { try { return await p; } catch (e) { console.error('Bilan · ' + key, e); missing[key] = e; return empty; } };

  const [gymProfile, exercises, logs, workouts, runs, swims, stretch, active, races, weights, meals, nut, habits, habitLogs, water, focus,
    history, assets, subs, orders, wishes, cash, yearly, monthly, books, notes, vision] = await Promise.all([
    get('gym_profile', one('gym_profile'), null),
    get('exercises', all('exercises', 'id, name, bw')),
    get('exercise_logs', all('exercise_logs', 'exercise_id, date, sets', q => q.gte('date', since).order('date'))),
    get('workout_logs', all('workout_logs', 'date, session_name, duration_min, total_volume_kg', q => q.gte('date', since).order('date'))),
    get('running_sessions', all('running_sessions', '*', q => q.gte('started_at', since).order('started_at'))),
    get('swim_sessions', all('swim_sessions', '*', q => q.gte('date', since).order('date'))),
    get('stretching_logs', all('stretching_logs', 'date, duration_min', q => q.gte('date', since).order('date'))),
    get('programme', import('./programs-data.js').then(m => m.getActiveProgram()), null),
    get('race_goals', all('race_goals', '*', q => q.order('race_date'))),
    get('body_weight_logs', all('body_weight_logs', 'date, weight, unit', q => q.gte('date', since).order('date'))),
    get('meal_logs', all('meal_logs', 'date, meal_type, custom_name, calories, protein_g, carbs_g, fat_g', q => q.gte('date', d30).order('date'))),
    get('nutrition_profile', one('nutrition_profile'), null),
    get('habits', all('habits', '*', q => q.order('order_index'))),
    get('habit_logs', all('habit_logs', 'habit_id, date, completed', q => q.gte('date', since).order('date'))),
    get('water_logs', all('water_logs', 'date, count', q => q.gte('date', since).order('date'))),
    get('focus_sessions', all('focus_sessions', 'started_at, seconds, task_type', q => q.gte('started_at', since).order('started_at'))),
    get('finance_history', all('finance_history', 'date, total', q => q.order('date'))),
    get('finance_assets', all('finance_assets', 'category, name, amount, updated_at', q => q.order('created_at'))),
    get('finance_subscriptions', all('finance_subscriptions', '*', q => q.order('created_at'))),
    get('finance_orders', all('finance_orders', '*', q => q.order('created_at'))),
    get('finance_wishlist', all('finance_wishlist', '*', q => q.order('created_at'))),
    get('cash_flow_entries', all('cash_flow_entries', 'month, year, direction, category, name, amount', q => q.order('year').order('month'))),
    get('yearly_objectives', all('yearly_objectives', '*', q => q.order('year'))),
    get('monthly_objectives', all('monthly_objectives', '*', q => q.order('year').order('month'))),
    get('books', all('books', 'id, title, author, status, category, finished_at, started_at', q => q.order('created_at'))),
    get('day_notes', all('day_notes', 'date, note', q => q.gte('date', since).order('date'))),
    get('vision', loadVision(), null),
  ]);

  const units = gymProfile?.units === 'lb' ? 'lb' : 'kg';
  const exById = Object.fromEntries(exercises.map(e => [e.id, e]));
  const d = { today, year: +today.slice(0, 4), units, missing, exercises, workouts, runs, swims, stretch, active, races, meals, nut, habits, habitLogs, water, focus,
    history: history.map(h => ({ date: h.date, total: Number(h.total) })), assets, subs, orders, wishes, cash, yearly, monthly, books, notes, vision,
    weights: weights.map(w => ({ date: w.date, kg: w.unit === 'lb' || w.unit === 'lbs' ? w.weight / 2.20462 : Number(w.weight) })),
    sets: flattenSets(logs, exById, units) };
  d.activityKcal = await loadActivityKcal(today).then(a => a.gym + a.run + a.swim).catch(() => 0);
  d.sessions = buildSessions(d);
  return d;
}

/** Taux CHF → devise choisie sur la page Finances. Sans réseau : on reste en CHF, sans deviner. */
export async function loadCurrency() {
  let cur = 'CHF';
  try { const v = localStorage.getItem('nw_currency'); if (v) cur = v.startsWith('"') ? JSON.parse(v) : v; } catch { /* CHF */ }
  if (cur === 'CHF') return { cur, rate: 1 };
  try {
    const r = await (await fetch('https://open.er-api.com/v6/latest/CHF', { signal: AbortSignal.timeout?.(5000) })).json();
    if (r?.rates?.[cur]) return { cur, rate: r.rates[cur] };
  } catch { /* taux indisponible */ }
  return { cur: 'CHF', rate: 1, wanted: cur };
}
