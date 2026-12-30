// ── Focus : sessions de travail envoyées par Focus50 (Mac et iPhone) ─────────
import { supabase } from './supabase.js';
import { dateStr } from './tz.js';

const TABLE = 'focus_sessions';
const PAGE = 1000; // Supabase renvoie 1000 lignes au plus par requête

/** Vrai si la migration 20261230_focus_sessions.sql n'a pas été exécutée. */
export function isMissingTable(error) {
  return !!error && (error.code === '42P01' || error.code === 'PGRST205');
}

export async function loadSessions(userId) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('id, source, external_id, task_key, task_title, task_type, project, task_done, started_at, ended_at, seconds')
      .eq('user_id', userId)
      .order('started_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

export async function importSessions(userId, source, sessions) {
  const rows = sessions.map(s => ({ user_id: userId, source, ...s }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase
      .from(TABLE)
      .upsert(rows.slice(i, i + 200), { onConflict: 'user_id,source,external_id' });
    if (error) throw error;
  }
}

export async function deleteSession(id) {
  const { error } = await supabase.from(TABLE).delete().eq('id', id);
  if (error) throw error;
}

// ── Lien d'import : focus.html#import=<JSON en base64url> ────────────────────
// { v: 1, src: 'mac' | 'iphone', s: [[id, tâche, titre, type, projet, début, fin, secondes, terminée], …] }
// début et fin en secondes Unix. Le contenu vient d'un lien : tout est vérifié.

export function parseImport(hash) {
  const match = /^#import=([\w-]+)$/.exec(hash || '');
  if (!match) return null;
  const bytes = Uint8Array.from(atob(match[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const { v, src, s } = JSON.parse(new TextDecoder().decode(bytes));
  if (v !== 1 || !['mac', 'iphone'].includes(src) || !Array.isArray(s) || s.length > 2000) {
    throw new Error('Format inconnu');
  }
  const text = (value, max) => String(value ?? '').trim().slice(0, max);
  const latest = Date.now() / 1000 + 86400;
  const sessions = new Map(); // un même id deux fois ferait échouer l'upsert
  for (const [id, key, title, type, project, start, end, seconds, done] of s) {
    const row = {
      external_id: text(id, 64),
      task_key: text(key, 64),
      task_title: text(title, 200) || 'Sans titre',
      task_type: text(type, 60) || null,
      project: text(project, 60) || null,
      task_done: !!done,
      seconds: Math.round(Number(seconds)),
    };
    const isValid = row.external_id && row.task_key && row.seconds > 0 && row.seconds <= 86400 &&
      start > 1.5e9 && end >= start && end < latest;
    if (!isValid) throw new Error('Session illisible');
    row.started_at = new Date(start * 1000).toISOString();
    row.ended_at = new Date(end * 1000).toISOString();
    sessions.set(row.external_id, row);
  }
  return { source: src, sessions: [...sessions.values()] };
}

// ── Synthèse ─────────────────────────────────────────────────────────────────

export const sumSeconds = rows => rows.reduce((n, r) => n + r.seconds, 0);

/** { 'YYYY-MM-DD': secondes } dans le fuseau de l'app. */
export function secondsByDay(rows) {
  const days = {};
  for (const r of rows) {
    const day = dateStr(new Date(r.started_at));
    days[day] = (days[day] || 0) + r.seconds;
  }
  return days;
}

/**
 * Temps moyen par tâche et par type, Mac et iPhone confondus.
 * `rows` choisit les tâches de la période ; leur temps est compté en entier avec `all`.
 * Comme dans Focus50 : seules les tâches terminées comptent, ou toutes si aucune ne l'est.
 */
export function averagesByType(rows, all) {
  const wanted = new Set(rows.map(r => r.source + '|' + r.task_key));
  const tasks = new Map();
  for (const r of all) {
    const key = r.source + '|' + r.task_key;
    if (!wanted.has(key)) continue;
    const task = tasks.get(key) || { seconds: 0, last: '' };
    task.seconds += r.seconds;
    // La session la plus récente porte l'état à jour de la tâche.
    if (r.started_at > task.last) {
      Object.assign(task, { last: r.started_at, type: r.task_type, done: r.task_done });
    }
    tasks.set(key, task);
  }
  const types = new Map();
  let untyped = 0;
  for (const task of tasks.values()) {
    if (!task.type) { untyped++; continue; }
    const key = task.type.toLocaleLowerCase('fr');
    if (!types.has(key)) types.set(key, { name: task.type, tasks: [] });
    types.get(key).tasks.push(task);
  }
  const averages = [...types.values()].map(({ name, tasks: list }) => {
    const done = list.filter(t => t.done);
    const counted = (done.length ? done : list).map(t => t.seconds);
    return {
      name,
      average: counted.reduce((a, b) => a + b, 0) / counted.length,
      min: Math.min(...counted),
      max: Math.max(...counted),
      counted: counted.length,
      done: done.length,
      open: list.length - done.length,
    };
  }).sort((a, b) => b.average - a.average);
  return { averages, untyped };
}
