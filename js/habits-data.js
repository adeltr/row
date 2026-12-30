import { supabase } from './supabase.js';
import { todayStr as tzToday, addDays as tzAddDays, dateStr as tzDateStr } from './tz.js';

// Session locale : pas d'aller-retour réseau de plus à chaque case cochée
async function getUserId() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  return session.user.id;
}

// ── Habits ────────────────────────────────────────────────────────────────────

export async function loadHabits() {
  const { data, error } = await supabase
    .from('habits')
    .select('*')
    .order('order_index')
    .order('created_at');
  if (error) throw error;
  return data;
}

export async function addHabit(fields) {
  const user_id = await getUserId();
  const { data, error } = await supabase
    .from('habits')
    .insert({ user_id, ...fields })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateHabit(id, fields) {
  const { data, error } = await supabase
    .from('habits')
    .update(fields)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteHabit(id) {
  const { error } = await supabase
    .from('habits')
    .delete()
    .eq('id', id);
  if (error) throw error;
}

// ── Habit Logs ────────────────────────────────────────────────────────────────

export async function loadHabitLogs(startDate, endDate) {
  const { data, error } = await supabase
    .from('habit_logs')
    .select('*')
    .gte('date', startDate)
    .lte('date', endDate)
    .order('date');
  if (error) throw error;
  return data;
}

export async function toggleHabitLog(habitId, dateStr, completed) {
  const user_id = await getUserId();
  const { data, error } = await supabase
    .from('habit_logs')
    .upsert(
      { user_id, habit_id: habitId, date: dateStr, completed },
      { onConflict: 'habit_id,date' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateHabitLog(habitId, dateStr, fields) {
  const user_id = await getUserId();
  const { data, error } = await supabase
    .from('habit_logs')
    .upsert(
      { user_id, habit_id: habitId, date: dateStr, ...fields },
      { onConflict: 'habit_id,date' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ── Habitude RUN / CARDIO 5 km ───────────────────────────────────────────────
// Le type d'activité (course, natation 1000 m, vélo…) est stocké dans
// habit_logs.notes, colonne déjà existante : aucune donnée n'est perdue.

export const CARDIO_HABIT_NAME = 'RUN / CARDIO 5 km';
export const CARDIO_ACTIVITIES = [
  { key: 'course',   icon: '🏃', label: 'Course 5 km' },
  { key: 'natation', icon: '🏊', label: 'Natation 1000 m' },
  { key: 'velo',     icon: '🚴', label: 'Vélo' },
  { key: 'autre',    icon: '❤️', label: 'Autre cardio' },
];

export function isCardioHabit(h) {
  if (!h || !h.name) return false;
  return /cardio/i.test(h.name) || /^\s*(run|running|course)\b/i.test(h.name);
}

/** Icône associée au type d'activité noté sur un log. */
export function cardioIconFor(notes) {
  const n = (notes || '').toLowerCase();
  if (/natation|nage|swim|piscine/.test(n)) return '🏊';
  if (/v[ée]lo|bike|spinning/.test(n)) return '🚴';
  if (/course|run|tapis|marche|norwegian|4x4/.test(n)) return '🏃';
  return n ? '❤️' : '';
}

/** Renomme (une seule fois) l'ancienne habitude « RUN » en « RUN / CARDIO 5 km ». */
export async function ensureCardioHabitName(habits) {
  const targets = (habits || []).filter(h => isCardioHabit(h) && !/cardio/i.test(h.name));
  for (const h of targets) {
    try {
      const updated = await updateHabit(h.id, { name: CARDIO_HABIT_NAME, icon: h.icon || '🏃' });
      Object.assign(h, updated);
    } catch (e) { console.warn('Rename cardio habit failed', e); }
  }
  return habits;
}

/**
 * Coche automatiquement l'habitude RUN / CARDIO pour une date (appelé par la
 * page Gym quand une séance natation ≥ 1000 m ou course ≥ 5 km est enregistrée).
 * Renvoie le log, ou null si aucune habitude cardio n'existe.
 */
export async function markCardioHabit(dateStr, activityNote) {
  const habits = await loadHabits();
  await ensureCardioHabitName(habits);
  const h = habits.find(x => x.active && isCardioHabit(x));
  if (!h) return null;
  const { data: existing } = await supabase
    .from('habit_logs').select('notes, completed')
    .eq('habit_id', h.id).eq('date', dateStr).maybeSingle();
  let notes = activityNote || null;
  if (existing && existing.completed && existing.notes && activityNote && !existing.notes.includes(activityNote)) {
    notes = existing.notes + ' + ' + activityNote;
  } else if (existing && existing.notes && !activityNote) {
    notes = existing.notes;
  }
  return updateHabitLog(h.id, dateStr, { completed: true, notes });
}

// ── Day Notes ─────────────────────────────────────────────────────────────────

export async function loadDayNote(dateStr) {
  const { data, error } = await supabase
    .from('day_notes')
    .select('*')
    .eq('date', dateStr)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveDayNote(dateStr, note) {
  const user_id = await getUserId();
  const { data, error } = await supabase
    .from('day_notes')
    .upsert(
      { user_id, date: dateStr, note },
      { onConflict: 'user_id,date' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteDayNote(dateStr) {
  const user_id = await getUserId();
  const { error } = await supabase
    .from('day_notes')
    .delete()
    .eq('user_id', user_id)
    .eq('date', dateStr);
  if (error) throw error;
}

export async function loadDayNotes(startDate, endDate) {
  const { data, error } = await supabase
    .from('day_notes')
    .select('*')
    .gte('date', startDate)
    .lte('date', endDate)
    .order('date');
  if (error) throw error;
  return data;
}

// ── Challenges ────────────────────────────────────────────────────────────────

export async function loadActiveChallenges() {
  const { data, error } = await supabase
    .from('challenges')
    .select('*')
    .eq('status', 'active')
    .order('created_at');
  if (error) throw error;
  return data;
}

export async function loadAllChallenges() {
  const { data, error } = await supabase
    .from('challenges')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function addChallenge(fields) {
  const user_id = await getUserId();
  const { data, error } = await supabase
    .from('challenges')
    .insert({ user_id, ...fields })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateChallenge(id, fields) {
  const { data, error } = await supabase
    .from('challenges')
    .update(fields)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ── Streak helpers ────────────────────────────────────────────────────────────

export function computeStreak(habitId, logs, strict) {
  const todayStr = tzToday();

  const completedDates = new Set(
    logs
      .filter(l => l.habit_id === habitId && l.completed)
      .map(l => l.date)
  );

  let streak = 0;
  let s = todayStr;
  // allow today to not be checked yet without breaking streak
  if (!completedDates.has(todayStr)) s = tzAddDays(s, -1);

  while (completedDates.has(s)) {
    streak++;
    s = tzAddDays(s, -1);
  }
  return streak;
}

// ── Realtime ──────────────────────────────────────────────────────────────────

export function subscribeHabits(callback) {
  return supabase
    .channel('habits_rt')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'habits' }, callback)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'habit_logs' }, callback)
    .subscribe();
}

export function subscribeChallenges(callback) {
  return supabase
    .channel('challenges_rt')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'challenges' }, callback)
    .subscribe();
}
