// ── Lire et enregistrer une journée, quelle que soit la donnée ──
// Utilisé par la fenêtre de saisie et par l'import CSV. Réutilise les modules
// existants dès qu'ils savent déjà enregistrer la donnée.
import { supabase } from './supabase.js';
import * as TZ from './tz.js';
import { findOrCreateExerciseId } from './workouts-data.js';
import { syncProfileWeight } from './nutrition-data.js';
import { updateHabitLog } from './habits-data.js';
import * as Run from './running-data.js';
import { autoCheckCardioHabit } from './cardio-data.js';

export const TYPES = { muscu: 'Muscu', course: 'Course', natation: 'Natation', stretching: 'Stretching', sommeil: 'Sommeil', sante: 'Pas et cœur', poids: 'Poids', nutrition: 'Nutrition', habitudes: 'Habitudes', argent: 'Argent' };
export const MANUEL = 'Saisie manuelle';
export const absent = e => !!e && ['42P01', '42703', 'PGRST205', 'PGRST204'].includes(e.code);
/** Message clair plutôt qu'un code d'erreur. */
export function expliquer(e) {
  if (absent(e)) return 'Il manque des tables dans Supabase. Exécute d’abord le fichier 20261231_saisie_import.sql, puis réessaie.';
  if (e?.code === '23502') return 'Supabase refuse une durée ou une distance vide. Exécute d’abord le fichier 20261231_saisie_import.sql.';
  if (e?.code === '23505') return 'Il y a déjà une entrée ce jour-là.';
  return 'Non enregistré. Vérifie ta connexion et réessaie.';
}
export const uid = async () => { const { data: { session } } = await supabase.auth.getSession(); if (!session) throw new Error('Not authenticated'); return session.user.id; };
const ok = ({ data, error }) => { if (error) throw error; return data; };
/** Table pas encore créée → null, pour que le reste s'affiche quand même. */
const doux = async q => { const { data, error } = await q; if (error) { if (absent(error)) return null; throw error; } return data; };
const T = t => supabase.from(t).select('*');

export async function lireJour(date) {
  const [y, m] = date.split('-').map(Number);
  const [workouts, logs, exercises, runs, swims, stretch, sleep, health, weight, meals, total, habits, habitLogs, cash, prof] = await Promise.all([
    T('workout_logs').eq('date', date).then(ok), T('exercise_logs').eq('date', date).then(ok), T('exercises').order('position').then(ok), T('running_sessions').eq('started_at', date).then(ok),
    doux(T('swim_sessions').eq('date', date)), T('stretching_logs').eq('date', date).then(ok), doux(T('sleep_logs').eq('date', date).maybeSingle()), doux(T('daily_health').eq('date', date).maybeSingle()),
    T('body_weight_logs').eq('date', date).maybeSingle().then(ok), T('meal_logs').eq('date', date).then(ok), doux(T('nutrition_days').eq('date', date).maybeSingle()),
    T('habits').order('order_index').then(ok), T('habit_logs').eq('date', date).then(ok), T('cash_flow_entries').eq('year', y).eq('month', m).then(ok), T('gym_profile').maybeSingle().then(ok)]);
  return { date, workouts, logs: logs.filter(l => (l.sets || []).length), exercises, runs, swims: swims || [], stretch, sleep, health, weight, meals, total, habits: habits.filter(h => h.active), habitLogs, cash, units: prof?.units === 'lb' ? 'lb' : 'kg' };
}

// ── Muscu ───────────────────────────────────────────────────────
export const chargeDe = (s, units) => s.weight != null ? Number(s.weight) || 0 : units === 'lb' ? Math.round((Number(s.weight_kg) || 0) * 22.0462) / 10 : Number(s.weight_kg) || 0;
/** Garde les champs d'origine (RIR, notes…) et ne change que la charge et les répétitions. */
function versSerie(s, units) {
  const raw = s.raw || {};
  if (s.raw && chargeDe(raw, units) === s.poids && Number(raw.reps) === s.reps) return raw;
  const { weight_kg, ...r } = raw;
  return s.raw && raw.weight == null ? { ...r, weight_kg: units === 'lb' ? s.poids / 2.20462 : s.poids, reps: s.reps } : { ...r, weight: s.poids, reps: s.reps, ...(s.src ? { src: s.src } : {}) };
}
export async function ecrireSeries(exercise_id, date, sets) {
  const user_id = await uid();
  if (!sets.length) return ok(await supabase.from('exercise_logs').delete().eq('user_id', user_id).eq('exercise_id', exercise_id).eq('date', date));
  return ok(await supabase.from('exercise_logs').upsert({ user_id, exercise_id, date, sets }, { onConflict: 'user_id,exercise_id,date' }));
}
/** exos = [{ nom, exId?, nomAvant?, series: [{ poids, reps, raw? }] }] ; avant = lireJour(date). */
export async function saveMuscu(date, { id, titre, min, exos }, avant) {
  const u = avant.units, par = new Map();
  for (const e of exos) {
    const exId = e.exId && e.nom === e.nomAvant ? e.exId : await findOrCreateExerciseId(e.nom);
    par.set(exId, [...(par.get(exId) || []), ...e.series.map(s => versSerie(s, u))]);
  }
  for (const [exId, sets] of par) await ecrireSeries(exId, date, sets);
  for (const l of avant.logs) if (!par.has(l.exercise_id)) await ecrireSeries(l.exercise_id, date, []);
  const user_id = await uid();
  if (id) ok(await supabase.from('workout_logs').update({ session_name: titre || null, duration_min: min }).eq('id', id));
  else if (min || titre) ok(await supabase.from('workout_logs').insert({ user_id, date, session_name: titre || null, duration_min: min }));
}
export async function supprimerMuscu(avant, id) {
  for (const l of avant.logs) await ecrireSeries(l.exercise_id, avant.date, []);
  if (id) ok(await supabase.from('workout_logs').delete().eq('id', id));
}

// ── Course, natation, stretching ────────────────────────────────
export async function saveCourse(date, { id, km, min, source }) {
  const duration_sec = min == null ? null : Math.round(min * 60), f = { started_at: date, distance_km: km, duration_sec, pace_sec_per_km: Run.calcPace(km, duration_sec), ...(source ? { source } : {}) };
  if (id) return Run.updateSession(id, f);
  const s = await Run.addSession({ run_type: 'easy', splits: [], ...f });
  const p = f.pace_sec_per_km;
  if (p && p >= 140 && p <= 1500) await Run.checkAndUpdatePRs(s).catch(console.warn);
  return s;
}
export async function saveNatation(date, { id, m, min, source }) {
  const duration_sec = min == null ? null : Math.round(min * 60), f = { date, total_distance_m: m || 0, duration_sec, pace_sec_per_100m: m && duration_sec ? Math.round(duration_sec / m * 100) : null, ...(source ? { source } : {}) };
  if (id) return ok(await supabase.from('swim_sessions').update(f).eq('id', id));
  return ok(await supabase.from('swim_sessions').insert({ user_id: await uid(), sets: [], ...f }));
}
export async function saveStretching(date, { id, min, notes, source }) {
  const f = { date, duration_min: min == null ? null : Math.round(min), ...(notes !== undefined ? { notes: notes || null } : {}), ...(source ? { source } : {}) };
  if (id) return ok(await supabase.from('stretching_logs').update(f).eq('id', id));
  return ok(await supabase.from('stretching_logs').insert({ user_id: await uid(), ...f }));
}
/** Même règle que Gym : 5 km ou 1 000 m cochent RUN / CARDIO, sauf si tu avais noté « non ». */
export async function cocherCardio(type, date, dist) {
  const { data: h } = await supabase.from('habits').select('*'), { data: l } = await supabase.from('habit_logs').select('*').eq('date', date);
  const c = (h || []).find(x => x.active && /cardio|^\s*run/i.test(x.name)); if (!c || (l || []).some(x => x.habit_id === c.id)) return false;
  return autoCheckCardioHabit(type === 'natation' ? { kind: 'swim', dateStr: date, distanceM: dist } : { kind: 'run', dateStr: date, distanceKm: dist });
}
export const supprimer = async (table, id) => ok(await supabase.from(table).delete().eq('id', id));

// ── Une ligne par jour ──────────────────────────────────────────
export async function saveJour(table, date, fields) { return ok(await supabase.from(table).upsert({ user_id: await uid(), date, ...fields }, { onConflict: 'user_id,date' })); }
export async function savePoids(date, kg, source) {
  // Sans arrondi : une pesée importée garde sa valeur exacte
  await saveJour('body_weight_logs', date, { weight: kg, unit: 'kg', ...(source ? { source } : {}) });
  // La cible suit la pesée la plus récente, jamais le profil par défaut
  await syncProfileWeight().catch(console.warn);
}
export async function saveHabitudes(date, etats) { for (const [id, completed] of Object.entries(etats)) await updateHabitLog(id, date, { completed }); }

// ── Argent ──────────────────────────────────────────────────────
export async function saveArgent({ id, ym, direction, category, name, montant, devise, taux, source }) {
  const [year, month] = ym.split('-').map(Number), r = devise === 'CHF' ? 1 : taux?.[devise];
  if (!r) throw Object.assign(new Error('taux'), { taux: true });
  const f = { year, month, direction, category, name, amount: Math.round(montant / r * 100) / 100, entered_amount: montant, entered_currency: devise, ...(source ? { source } : {}) };
  if (id) ok(await supabase.from('cash_flow_entries').update(f).eq('id', id)); else ok(await supabase.from('cash_flow_entries').insert({ user_id: await uid(), is_recurring: false, ...f }));
}
export async function recalculerMois(yms) { const { computeMonthlySnapshot } = await import('./cashflow-data.js'); for (const k of new Set(yms)) await computeMonthlySnapshot(+k.slice(5), +k.slice(0, 4)).catch(console.warn); }
