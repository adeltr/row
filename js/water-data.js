import { supabase } from './supabase.js';

// ── Profile ────────────────────────────────────────────────────

export async function loadProfile() {
  const { data } = await supabase
    .from('water_profile')
    .select('*')
    .maybeSingle();
  return data;
}

export async function saveProfile(fields) {
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase
    .from('water_profile')
    .upsert({ user_id: user.id, ...fields }, { onConflict: 'user_id' });
  if (error) throw error;
}

// ── Daily log ──────────────────────────────────────────────────

export async function loadLog(dateStr) {
  const { data } = await supabase
    .from('water_logs')
    .select('count')
    .eq('date', dateStr)
    .maybeSingle();
  return data ? data.count : 0;
}

/** Compte + objectif du jour, pour l'accueil. Lève une erreur si Supabase ne répond pas.
 *  Même formule que l'onglet Eau (wCalcTarget) ; sans profil d'eau, pas d'objectif. */
export async function loadDay(dateStr) {
  const [p, l] = await Promise.all([
    supabase.from('water_profile').select('*').maybeSingle(),
    supabase.from('water_logs').select('count').eq('date', dateStr).maybeSingle(),
  ]);
  if (p.error) throw p.error;
  if (l.error) throw l.error;
  const w = p.data;
  const out = { count: l.data ? l.data.count : 0, goal: null, unit: w?.unit || 'bottle' };
  if (w && w.weight_kg) {
    const kg = w.weight_unit === 'lb' ? w.weight_kg / 2.20462 : Number(w.weight_kg);
    const subs = (Array.isArray(w.substances) ? w.substances : [])
      .reduce((s, x) => s + Math.max(0, ((x.dose ?? x.defaultDose) || 0) * (x.mlPerUnit || 0)), 0);
    const total = kg * 35 + (w.activity_hrs_per_week ?? 5) / 7 * 500
      + Math.max(0, (w.caffeine_mg_per_day ?? 200) - 200) * 1.5 + subs
      + ((w.sex ?? 'm') === 'm' ? 200 : 0) + ((w.age || 0) >= 50 ? 100 : 0);
    const vol = { bottle: w.bottle_ml || 500, glass: w.glass_ml || 250, oz: 30, ml: 1 }[out.unit] || 500;
    out.goal = Math.ceil(total / vol);
  }
  return out;
}

export async function setLogCount(dateStr, count) {
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase
    .from('water_logs')
    .upsert(
      { user_id: user.id, date: dateStr, count },
      { onConflict: 'user_id,date' }
    );
  if (error) throw error;
}

export async function incrementLog(dateStr) {
  const current = await loadLog(dateStr);
  await setLogCount(dateStr, current + 1);
  return current + 1;
}

// ── Realtime ────────────────────────────────────────────────────

export function subscribeLog(callback) {
  return supabase
    .channel('water_logs_rt')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'water_logs' }, callback)
    .subscribe();
}
