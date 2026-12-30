import { supabase } from './supabase.js';
import * as TZ from './tz.js';

async function getUserId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  return user.id;
}

// Colonnes ajoutées par la migration 20261215. Si la migration n'a pas encore
// été exécutée, on retombe sur l'ancien schéma au lieu de casser l'enregistrement.
const NEW_PROFILE_COLS = ['weight_updated_at', 'calorie_adjust_kcal', 'last_adaptive_check', 'adaptive_history', 'goal_weight_kg'];
const NEW_FOOD_COLS = ['source', 'external_id'];
let _legacySchema = false;

export function isLegacySchema() { return _legacySchema; }

function isMissingColumnError(error) {
  if (!error) return false;
  const msg = (error.message || '') + ' ' + (error.details || '');
  return error.code === 'PGRST204' || error.code === '42703' || /column .* (does not exist|not find)|schema cache/i.test(msg);
}
function isMissingTableError(error) {
  if (!error) return false;
  const msg = error.message || '';
  return error.code === 'PGRST205' || error.code === '42P01' || /relation .* does not exist|could not find the table/i.test(msg);
}
function strip(obj, keys) {
  const out = { ...obj };
  keys.forEach(k => delete out[k]);
  return out;
}

export const PROTEIN_FIXED_G = 200;
export const DEFAULT_GOAL_WEIGHT_KG = 90;
export const KCAL_FLOOR = 1200;

// ── Nutrition profile ──────────────────────────────────────────
// IMPORTANT (bug profil) : loadProfile LÈVE une erreur si Supabase échoue,
// au lieu de renvoyer null. Un null signifie donc « aucun profil enregistré »,
// jamais « pas encore chargé » — l'UI ne peut plus écraser le vrai profil.

export async function loadProfile() {
  const { data, error } = await supabase
    .from('nutrition_profile')
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function upsertProfile(fields) {
  const user_id = await getUserId();
  const row = { user_id, ...fields, updated_at: new Date().toISOString() };
  let { error } = await supabase
    .from('nutrition_profile')
    .upsert(row, { onConflict: 'user_id' });
  if (error && isMissingColumnError(error)) {
    _legacySchema = true;
    ({ error } = await supabase
      .from('nutrition_profile')
      .upsert(strip(row, NEW_PROFILE_COLS), { onConflict: 'user_id' }));
  }
  if (error) throw error;
}

// ── Pesées (table body_weight_logs, partagée avec la page Gym) ─

function toKg(weight, unit) {
  const w = Number(weight);
  return (unit === 'lbs' || unit === 'lb') ? Math.round(w * 0.453592 * 10) / 10 : w;
}

/** Pesées des `days` derniers jours, triées par date croissante, en kg. */
export async function loadWeighIns(days = 180) {
  const since = TZ.addDays(TZ.todayStr(), -days);
  const { data, error } = await supabase
    .from('body_weight_logs')
    .select('date, weight, unit')
    .gte('date', since)
    .order('date', { ascending: true });
  if (error) throw error;
  return (data || []).map(r => ({ date: r.date, kg: toKg(r.weight, r.unit) }));
}

async function latestWeighIn() {
  const { data, error } = await supabase
    .from('body_weight_logs')
    .select('date, weight, unit')
    .order('date', { ascending: false })
    .limit(1);
  if (error) throw error;
  const r = data && data[0];
  return r ? { date: r.date, kg: toKg(r.weight, r.unit) } : null;
}

/**
 * Enregistre une pesée. Si c'est la plus récente, elle devient le « poids actuel »
 * du profil (→ la cible calorique est recalculée automatiquement).
 */
export async function logWeighIn(dateStr, kg) {
  const user_id = await getUserId();
  const weight = Math.round(Number(kg) * 10) / 10;
  const { error } = await supabase
    .from('body_weight_logs')
    .upsert({ user_id, date: dateStr, weight, unit: 'kg' }, { onConflict: 'user_id,date' });
  if (error) throw error;
  await syncProfileWeight();
}

export async function deleteWeighIn(dateStr) {
  const user_id = await getUserId();
  const { error } = await supabase
    .from('body_weight_logs')
    .delete()
    .eq('user_id', user_id)
    .eq('date', dateStr);
  if (error) throw error;
  await syncProfileWeight();
}

/** Aligne nutrition_profile.weight_kg sur la pesée la plus récente (patch partiel). */
export async function syncProfileWeight() {
  const last = await latestWeighIn();
  if (!last) return null;
  const user_id = await getUserId();
  let { error } = await supabase
    .from('nutrition_profile')
    .update({ weight_kg: last.kg, weight_updated_at: last.date, updated_at: new Date().toISOString() })
    .eq('user_id', user_id);
  if (error && isMissingColumnError(error)) {
    _legacySchema = true;
    ({ error } = await supabase
      .from('nutrition_profile')
      .update({ weight_kg: last.kg, updated_at: new Date().toISOString() })
      .eq('user_id', user_id));
  }
  if (error) throw error;
  return last;
}

// ── Cible adaptative (chaque dimanche) ─────────────────────────

function windowAvg(weighIns, fromStr, toStr) {
  const pts = weighIns.filter(w => w.date >= fromStr && w.date <= toStr);
  if (!pts.length) return { avg: null, n: 0 };
  return { avg: pts.reduce((s, w) => s + w.kg, 0) / pts.length, n: pts.length };
}

/**
 * Règle : perte = moyenne 7 j semaine précédente − moyenne 7 j semaine finissant ce dimanche.
 *   perte > 1 kg/sem   → +150 kcal (on perd trop vite)
 *   perte < 0,3 kg/sem → −150 kcal (on stagne)
 *   sinon              → inchangé
 */
export function computeAdaptiveStep(weighIns, sundayStr) {
  const cur  = windowAvg(weighIns, TZ.addDays(sundayStr, -6),  sundayStr);
  const prev = windowAvg(weighIns, TZ.addDays(sundayStr, -13), TZ.addDays(sundayStr, -7));
  const base = {
    week_end: sundayStr,
    prev_avg: prev.avg != null ? Math.round(prev.avg * 100) / 100 : null,
    curr_avg: cur.avg  != null ? Math.round(cur.avg * 100) / 100  : null,
    prev_n: prev.n, curr_n: cur.n,
  };
  if (!cur.n || !prev.n) {
    return { ...base, loss_kg: null, delta: 0, rule: 'insufficient' };
  }
  const loss = Math.round((prev.avg - cur.avg) * 100) / 100;
  let delta = 0, rule = 'on_track';
  if (loss > 1)        { delta = +150; rule = 'too_fast'; }
  else if (loss < 0.3) { delta = -150; rule = 'too_slow'; }
  return { ...base, loss_kg: loss, delta, rule };
}

/** Dernier dimanche ≤ aujourd'hui (Toronto). */
export function lastSundayStr(today = TZ.todayStr()) {
  return TZ.dayOfWeek(today) === 0 ? today : TZ.addDays(TZ.mondayOf(today), -1);
}

/**
 * Applique les ajustements des dimanches non encore traités (max 4).
 * Renvoie le profil mis à jour (ou le même si rien à faire / migration absente).
 */
export async function runWeeklyAdaptiveCheck(profile, weighIns) {
  if (!profile || !('calorie_adjust_kcal' in profile)) return profile; // migration non exécutée
  const lastSun = lastSundayStr();
  const done = profile.last_adaptive_check;
  if (done && done >= lastSun) return profile;

  const sundays = [];
  if (!done) sundays.push(lastSun);
  else for (let s = TZ.addDays(done, 7); s <= lastSun; s = TZ.addDays(s, 7)) sundays.push(s);
  const todo = sundays.slice(-4);

  let adjust = Number(profile.calorie_adjust_kcal) || 0;
  const history = Array.isArray(profile.adaptive_history) ? [...profile.adaptive_history] : [];
  todo.forEach(sun => {
    const step = computeAdaptiveStep(weighIns, sun);
    adjust = Math.max(-1000, Math.min(1000, adjust + step.delta));
    history.push({ ...step, adjust_after: adjust, computed_at: TZ.todayStr() });
  });

  const patch = {
    calorie_adjust_kcal: adjust,
    last_adaptive_check: lastSun,
    adaptive_history: history.slice(-26),
  };
  const { error } = await supabase
    .from('nutrition_profile')
    .update(patch)
    .eq('user_id', profile.user_id);
  if (error) { console.warn('Adaptive check not saved:', error); return profile; }
  return { ...profile, ...patch };
}

/** Texte français expliquant une étape d'ajustement. */
export function explainAdaptiveStep(step) {
  if (!step) return 'Aucun ajustement calculé pour l’instant.';
  const f = n => (n == null ? '—' : Number(n).toFixed(2).replace('.', ','));
  if (step.rule === 'insufficient') {
    return `Semaine au ${TZ.fmtFr(step.week_end, { day: 'numeric', month: 'short' })} : pas assez de pesées ` +
      `(${step.prev_n} la semaine d’avant, ${step.curr_n} cette semaine) → cible inchangée.`;
  }
  const verdict = step.rule === 'too_fast'
    ? 'perte > 1 kg/sem → +150 kcal pour préserver le muscle'
    : step.rule === 'too_slow'
      ? 'perte < 0,3 kg/sem → −150 kcal pour relancer la perte'
      : 'perte entre 0,3 et 1 kg/sem → cible inchangée';
  return `Moyenne 7 j : ${f(step.prev_avg)} kg → ${f(step.curr_avg)} kg, soit ${step.loss_kg >= 0 ? 'une perte' : 'une prise'} de ` +
    `${f(Math.abs(step.loss_kg))} kg. ${verdict.charAt(0).toUpperCase() + verdict.slice(1)}.`;
}

// ── Food database ─────────────────────────────────────────────

function cleanQuery(q) {
  // Les caractères , ( ) " cassent le filtre .or() de PostgREST
  return (q || '').replace(/[,()"\\]/g, ' ').trim();
}

export async function loadFoods(query, limit = 8) {
  const q = cleanQuery(query);
  if (!q) return [];
  const { data, error } = await supabase
    .from('foods')
    .select('*')
    .or(`name.ilike.%${q}%,aliases.cs.["${q.toLowerCase()}"]`)
    .order('is_custom', { ascending: true })
    .order('name', { ascending: true })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function loadFoodsById(ids) {
  if (!ids || !ids.length) return [];
  const { data, error } = await supabase
    .from('foods')
    .select('*')
    .in('id', ids);
  if (error) throw error;
  return data || [];
}

export async function addCustomFood(fields) {
  const user_id = await getUserId();
  const row = { user_id, is_custom: true, ...fields };
  let { data, error } = await supabase.from('foods').insert(row).select().single();
  if (error && isMissingColumnError(error)) {
    ({ data, error } = await supabase.from('foods').insert(strip(row, NEW_FOOD_COLS)).select().single());
  }
  if (error) throw error;
  return data;
}

export async function updateFood(id, fields) {
  const { data, error } = await supabase
    .from('foods')
    .update(fields)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteFood(id) {
  const { error } = await supabase
    .from('foods')
    .delete()
    .eq('id', id);
  if (error) throw error;
}

// ── Open Food Facts (API publique, sans clé) ─────────────────

function num(v) { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; }

export function normalizeOffProduct(p) {
  const n = p.nutriments || {};
  let kcal = n['energy-kcal_100g'];
  if (kcal == null && n['energy_100g'] != null) kcal = num(n['energy_100g']) / 4.184; // kJ → kcal
  if (kcal == null && n['energy-kj_100g'] != null) kcal = num(n['energy-kj_100g']) / 4.184;
  const name = (p.product_name_fr || p.product_name || '').trim();
  if (!name || kcal == null) return null;
  const brand = (p.brands || '').split(',')[0].trim();
  const serving = num(p.serving_quantity);
  return {
    name: brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} (${brand})` : name,
    calories_per_100g: Math.round(num(kcal) * 10) / 10,
    protein_g: Math.round(num(n.proteins_100g) * 10) / 10,
    carbs_g:   Math.round(num(n.carbohydrates_100g) * 10) / 10,
    fat_g:     Math.round(num(n.fat_100g) * 10) / 10,
    fiber_g:   Math.round(num(n.fiber_100g) * 10) / 10,
    default_portion_g: serving > 0 && serving < 2000 ? Math.round(serving) : 100,
    external_id: p.code ? String(p.code) : null,
    source: 'openfoodfacts',
  };
}

export async function searchOpenFoodFacts(query, limit = 10) {
  const q = (query || '').trim();
  if (!q) return [];
  const params = new URLSearchParams({
    search_terms: q, search_simple: '1', action: 'process', json: '1',
    page_size: String(limit * 2), lc: 'fr',
    fields: 'code,product_name,product_name_fr,brands,nutriments,serving_quantity',
  });
  const resp = await fetch('https://world.openfoodfacts.org/cgi/search.pl?' + params.toString());
  if (!resp.ok) throw new Error('Open Food Facts indisponible (' + resp.status + ')');
  const json = await resp.json();
  return (json.products || []).map(normalizeOffProduct).filter(Boolean).slice(0, limit);
}

/** Enregistre un produit OFF comme aliment perso (réutilise s'il existe déjà). */
export async function importOffFood(item) {
  const user_id = await getUserId();
  if (item.external_id) {
    const { data, error } = await supabase
      .from('foods').select('*')
      .eq('user_id', user_id).eq('external_id', item.external_id).limit(1);
    if (!error && data && data[0]) return data[0];
  }
  const { data: byName } = await supabase
    .from('foods').select('*')
    .eq('user_id', user_id).ilike('name', item.name).limit(1);
  if (byName && byName[0]) return byName[0];
  return addCustomFood({ ...item });
}

// ── Favoris & récents ─────────────────────────────────────────

export async function loadFavoriteFoods() {
  const { data, error } = await supabase
    .from('food_favorites')
    .select('food_id, created_at')
    .order('created_at', { ascending: false });
  if (error) {
    if (isMissingTableError(error)) { _legacySchema = true; return []; }
    throw error;
  }
  const ids = (data || []).map(r => r.food_id);
  const foods = await loadFoodsById(ids);
  const byId = Object.fromEntries(foods.map(f => [f.id, f]));
  return ids.map(id => byId[id]).filter(Boolean);
}

export async function setFavorite(foodId, on) {
  const user_id = await getUserId();
  const q = on
    ? supabase.from('food_favorites').upsert({ user_id, food_id: foodId }, { onConflict: 'user_id,food_id' })
    : supabase.from('food_favorites').delete().eq('user_id', user_id).eq('food_id', foodId);
  const { error } = await q;
  if (error) throw error;
}

/** Derniers aliments loggés (distincts), avec la dernière quantité utilisée. */
export async function loadRecentFoods(limit = 10) {
  const { data, error } = await supabase
    .from('meal_logs')
    .select('food_id, quantity_g, created_at')
    .not('food_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(80);
  if (error) throw error;
  const seen = new Map();
  (data || []).forEach(r => { if (!seen.has(r.food_id)) seen.set(r.food_id, r.quantity_g); });
  const ids = [...seen.keys()].slice(0, limit);
  const foods = await loadFoodsById(ids);
  const byId = Object.fromEntries(foods.map(f => [f.id, f]));
  return ids.map(id => byId[id] && { ...byId[id], last_qty_g: seen.get(id) }).filter(Boolean);
}

// ── Meal logs ─────────────────────────────────────────────────

export async function loadDailyLogs(dateStr) {
  const { data, error } = await supabase
    .from('meal_logs')
    .select('*')
    .eq('date', dateStr)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

/** Calories dépensées à l'entraînement ce jour-là (muscu, course, natation). */
export async function loadActivityKcal(dateStr) {
  const rows = async (q) => { try { const { data, error } = await q; return error ? [] : (data || []); } catch { return []; } };
  const sum = list => list.reduce((a, r) => a + (r.calories_burned || 0), 0);
  const [wl, rl, sl] = await Promise.all([
    rows(supabase.from('workout_logs').select('calories_burned').eq('date', dateStr)),
    rows(supabase.from('running_sessions').select('calories_burned').eq('started_at', dateStr)),
    rows(supabase.from('swim_sessions').select('calories_burned').eq('date', dateStr)),
  ]);
  let gym = sum(wl);
  if (gym === 0) {
    const el = await rows(supabase.from('exercise_logs').select('sets').eq('date', dateStr));
    gym = el.reduce((a, r) => a + (Array.isArray(r.sets) ? r.sets.length : (r.sets || 0)) * 50, 0);
  }
  return { gym, run: sum(rl), swim: sum(sl) };
}

export async function addMealLog(fields) {
  const user_id = await getUserId();
  const { data, error } = await supabase
    .from('meal_logs')
    .insert({ user_id, ...fields })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** Construit les champs meal_log pour un aliment et une portion (0 kcal accepté). */
export function mealLogFields(food, portionG, dateStr, mealType) {
  const factor = portionG / 100;
  const r1 = v => Math.round((Number(v) || 0) * factor * 10) / 10;
  return {
    date: dateStr, meal_type: mealType,
    food_id: food.id || null,
    custom_name: food.name,
    quantity_g: portionG,
    calories:  Math.round((Number(food.calories_per_100g) || 0) * factor),
    protein_g: r1(food.protein_g),
    carbs_g:   r1(food.carbs_g),
    fat_g:     r1(food.fat_g),
    fiber_g:   r1(food.fiber_g),
  };
}

export async function updateMealLog(id, fields) {
  const { data, error } = await supabase
    .from('meal_logs')
    .update(fields)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteMealLog(id) {
  const { error } = await supabase
    .from('meal_logs')
    .delete()
    .eq('id', id);
  if (error) throw error;
}

// ── Quick favorites (top 10 used foods last 30 days) ──────────

export async function getTopUsedFoods(limit = 10) {
  const user_id = await getUserId();
  const sinceStr = TZ.addDays(TZ.todayStr(), -30);

  const { data, error } = await supabase
    .from('meal_logs')
    .select('food_id, custom_name')
    .eq('user_id', user_id)
    .gte('date', sinceStr)
    .not('food_id', 'is', null);
  if (error) throw error;

  const counts = {};
  (data || []).forEach(r => {
    counts[r.food_id] = (counts[r.food_id] || 0) + 1;
  });
  const sorted = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id);

  return loadFoodsById(sorted);
}

// ── Weekly summary ────────────────────────────────────────────

export async function loadWeeklyTotals(weekStartStr) {
  const endStr = TZ.addDays(weekStartStr, 6);

  const { data, error } = await supabase
    .from('meal_logs')
    .select('date, calories, protein_g, carbs_g, fat_g')
    .gte('date', weekStartStr)
    .lte('date', endStr)
    .order('date', { ascending: true });
  if (error) throw error;

  const days = {};
  for (let i = 0; i < 7; i++) {
    const k = TZ.addDays(weekStartStr, i);
    days[k] = { date: k, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  }
  (data || []).forEach(r => {
    if (!days[r.date]) return;
    days[r.date].calories  += r.calories  || 0;
    days[r.date].protein_g += r.protein_g || 0;
    days[r.date].carbs_g   += r.carbs_g   || 0;
    days[r.date].fat_g     += r.fat_g     || 0;
  });
  return Object.values(days);
}

// ── Récap hebdo ───────────────────────────────────────────────

/** Pente (kg/jour) par régression linéaire sur des pesées. */
export function weightTrendPerDay(weighIns) {
  if (!weighIns || weighIns.length < 2) return null;
  const x0 = weighIns[0].date;
  const xs = weighIns.map(w => TZ.diffDays(x0, w.date));
  const ys = weighIns.map(w => w.kg);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num_ = 0, den = 0;
  for (let i = 0; i < n; i++) { num_ += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return den ? num_ / den : null;
}

/**
 * Projection de la date d'atteinte du poids cible au rythme actuel
 * (tendance des 28 derniers jours de pesées).
 */
export function projectGoalDate(weighIns, goalKg = DEFAULT_GOAL_WEIGHT_KG, asOf = TZ.todayStr()) {
  const recent = weighIns.filter(w => w.date >= TZ.addDays(asOf, -27) && w.date <= asOf);
  const current = recent.length ? recent[recent.length - 1].kg : (weighIns.length ? weighIns[weighIns.length - 1].kg : null);
  if (current == null) return { status: 'no_data' };
  if (current <= goalKg) return { status: 'reached', current };
  const slope = weightTrendPerDay(recent);
  if (slope == null || recent.length < 2 || TZ.diffDays(recent[0].date, recent[recent.length - 1].date) < 5) {
    return { status: 'not_enough', current };
  }
  if (slope >= 0) return { status: 'not_losing', current, perWeek: slope * 7 };
  const days = Math.ceil((current - goalKg) / -slope);
  return { status: 'ok', current, perWeek: slope * 7, days, date: TZ.addDays(asOf, days) };
}

export async function loadWeekRecap(mondayStr) {
  const sundayStr = TZ.addDays(mondayStr, 6);
  const [days, weighIns, habitsRes, logsRes] = await Promise.all([
    loadWeeklyTotals(mondayStr),
    loadWeighIns(Math.max(60, TZ.diffDays(TZ.addDays(mondayStr, -35), TZ.todayStr()) + 1)),
    supabase.from('habits').select('id, name, icon, active, order_index').order('order_index'),
    supabase.from('habit_logs').select('habit_id, date, completed, notes').gte('date', mondayStr).lte('date', sundayStr),
  ]);
  const inWeek = weighIns.filter(w => w.date >= mondayStr && w.date <= sundayStr);
  // Poids de début = dernière pesée au plus tard le lundi (≤ 7 j avant), sinon 1re pesée de la semaine
  const atStart = weighIns.filter(w => w.date <= mondayStr && w.date >= TZ.addDays(mondayStr, -7));
  const startW = atStart[atStart.length - 1] || inWeek[0] || null;
  const endW = inWeek[inWeek.length - 1] || null;

  const logged = days.filter(d => d.calories > 0);
  const avg = k => logged.length ? Math.round(logged.reduce((s, d) => s + (d[k] || 0), 0) / logged.length) : null;

  const habits = (habitsRes.data || []).filter(h => h.active);
  const logs = (logsRes.data || []).filter(l => l.completed);
  const habitDays = days.map(d => ({
    date: d.date,
    done: habits.filter(h => logs.some(l => l.habit_id === h.id && l.date === d.date)).map(h => h.id),
  }));

  const asOf = sundayStr < TZ.todayStr() ? sundayStr : TZ.todayStr();
  return {
    monday: mondayStr, sunday: sundayStr,
    days, weighIns, inWeek, startW, endW,
    avgKcal: avg('calories'), avgProtein: avg('protein_g'), loggedDays: logged.length,
    habits, habitDays, habitLogs: logs,
    projection: projectGoalDate(weighIns, DEFAULT_GOAL_WEIGHT_KG, asOf),
  };
}

// ── Target computation (pure, no Supabase) ───────────────────
// Mifflin-St Jeor BMR × activité + objectif + ajustement adaptatif hebdo.
// Protéines fixes à 200 g/jour. activityKcal : dépense sportive du jour.

export function isProfileComplete(profile) {
  return !!(profile && profile.weight_kg && profile.height_cm && profile.age);
}

export function computeDailyTargets(profile, activityKcal = 0) {
  if (!isProfileComplete(profile)) {
    return { calories: null, protein_g: PROTEIN_FIXED_G, carbs_g: null, fat_g: null, breakdown: null, incomplete: true };
  }

  const w = Number(profile.weight_kg);
  const h = Number(profile.height_cm);
  const a = Number(profile.age);
  const isMale = profile.sex === 'male';

  // Mifflin-St Jeor BMR
  const bmr = isMale
    ? 10 * w + 6.25 * h - 5 * a + 5
    : 10 * w + 6.25 * h - 5 * a - 161;

  const activityMultipliers = {
    sedentary:  1.2,
    light:      1.375,
    moderate:   1.55,
    active:     1.725,
    very_active: 1.9
  };
  const multiplier = activityMultipliers[profile.activity_level] || 1.55;
  const tdee = Math.round(bmr * multiplier);

  // Goal adjustment
  const goalAdjustments = { lose: -500, maintain: 0, gain: 300 };
  const goalAdj = goalAdjustments[profile.goal] || 0;

  // Ajustement adaptatif cumulé (dimanches)
  const adaptAdj = Number(profile.calorie_adjust_kcal) || 0;

  // Activity bonus from today's exercise
  let actBonus = 0;
  if (activityKcal > 0) {
    actBonus = profile.goal === 'lose'
      ? Math.round(activityKcal * 0.5)
      : Math.round(activityKcal);
  }

  const raw = tdee + goalAdj + adaptAdj + actBonus;
  const calories = Math.max(KCAL_FLOOR, raw);

  // Protéines fixes 200 g ; lipides 25 % (ou valeur perso) ; glucides = le reste
  const protein_g = PROTEIN_FIXED_G;
  const fat_g     = profile.fat_target_g   || Math.round(calories * 0.25 / 9);
  const carbs_g   = profile.carbs_target_g || Math.max(0, Math.round((calories - protein_g * 4 - fat_g * 9) / 4));

  return {
    calories,
    protein_g,
    carbs_g,
    fat_g,
    breakdown: { bmr: Math.round(bmr), multiplier, tdee, goalAdj, adaptAdj, actBonus, floored: raw < KCAL_FLOOR }
  };
}

// ── Realtime ──────────────────────────────────────────────────

export function subscribeNutrition(callback) {
  return supabase
    .channel('meal_logs_rt')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'meal_logs' }, callback)
    .subscribe();
}
