// ── Cardio : natation, intervalles running, calories, habitude RUN / CARDIO ──
import { scrubAttr } from './ios-ui.js';
import { supabase } from './supabase.js';
import * as TZ from './tz.js';

async function getUserId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  return user.id;
}

// Seuils de coche automatique de l'habitude RUN / CARDIO 5 km
export const SWIM_HABIT_MIN_M = 1000;
export const RUN_HABIT_MIN_KM = 5;

// ── Poids actuel (profil nutrition → dernière pesée) ─────────────────────────
export async function getCurrentWeightKg() {
  try {
    const user_id = await getUserId();
    const { data } = await supabase.from('nutrition_profile').select('weight_kg').eq('user_id', user_id).limit(1);
    if (data && data[0] && data[0].weight_kg) return Number(data[0].weight_kg);
  } catch {}
  try {
    const { data } = await supabase.from('body_weight_logs').select('weight, unit').order('date', { ascending: false }).limit(1);
    const r = data && data[0];
    if (r) return (r.unit === 'lbs' || r.unit === 'lb') ? r.weight * 0.453592 : Number(r.weight);
  } catch {}
  return null;
}

// ── Formats ──────────────────────────────────────────────────────────────────
export function parseDuration(str) {
  // "1:02:30", "45:00", "45" (minutes si ≤ 3 chiffres sans ':'), "2700s"
  const s = String(str || '').trim().replace(',', '.');
  if (!s) return null;
  if (/^\d+s$/.test(s)) return parseInt(s, 10);
  const parts = s.split(':').map(p => parseFloat(p));
  if (parts.some(p => !Number.isFinite(p))) return null;
  if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
  return Math.round(parts[0] * 60); // minutes
}

export function formatDuration(sec) {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '—';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function formatPacePer100(secPer100) {
  if (!secPer100 || !Number.isFinite(secPer100)) return '—';
  return formatDuration(secPer100) + ' /100 m';
}

// ── NATATION ─────────────────────────────────────────────────────────────────
export const STROKES = [
  { key: 'crawl',   label: 'Crawl',   met: 8.3 },
  { key: 'brasse',  label: 'Brasse',  met: 8.0 },
  { key: 'dos',     label: 'Dos',     met: 7.0 },
  { key: 'alterne', label: 'Alterné', met: 7.5 },
];
const STROKE_MET = Object.fromEntries(STROKES.map(s => [s.key, s.met]));
export const REST_MET = 1.5;
export const DEFAULT_POOL_M = 25;
export const SWIM_TEMPLATE = {
  label: '10 × 4 longueurs, pause 30 s (1 000 m)',
  sets: [{ series: 10, lengths: 4, stroke: 'crawl', rest_sec: 30 }],
};

/** Calcule distance, pauses, temps actif, allure et calories d'une séance de natation. */
export function computeSwim({ poolM = DEFAULT_POOL_M, sets = [], durationSec = null, weightKg = null }) {
  const pool = Number(poolM) || DEFAULT_POOL_M;
  const clean = sets
    .map(s => ({
      series: Math.max(0, parseInt(s.series, 10) || 0),
      lengths: Math.max(0, parseInt(s.lengths, 10) || 0),
      stroke: STROKE_MET[s.stroke] ? s.stroke : 'crawl',
      rest_sec: Math.max(0, parseInt(s.rest_sec, 10) || 0),
    }))
    .filter(s => s.series > 0 && s.lengths > 0);
  const distByStroke = {};
  let distance = 0, rest = 0;
  clean.forEach(s => {
    const d = s.series * s.lengths * pool;
    distance += d;
    distByStroke[s.stroke] = (distByStroke[s.stroke] || 0) + d;
    rest += s.series * s.rest_sec;
  });
  if (clean.length) rest -= clean[clean.length - 1].rest_sec; // pas de pause après la dernière série
  rest = Math.max(0, rest);

  // Temps actif : temps total − pauses ; sans temps saisi, on estime 2:30 /100 m.
  const estimated = !durationSec;
  const total = durationSec || Math.round(distance / 100 * 150 + rest);
  const active = Math.max(total - rest, distance ? total * 0.3 : 0);

  let kcal = null;
  if (weightKg && distance > 0) {
    const metActive = Object.entries(distByStroke).reduce((s, [k, d]) => s + STROKE_MET[k] * d, 0) / distance;
    kcal = Math.round(metActive * weightKg * (active / 3600) + REST_MET * weightKg * (Math.min(rest, total) / 3600));
  }
  return {
    sets: clean,
    distance_m: distance,
    rest_sec: rest,
    total_sec: total,
    active_sec: Math.round(active),
    duration_estimated: estimated,
    pace_sec_per_100m: distance > 0 ? Math.round(total / (distance / 100)) : null,
    calories: kcal,
  };
}

export async function addSwimSession(fields) {
  const user_id = await getUserId();
  const { data, error } = await supabase.from('swim_sessions').insert({ user_id, ...fields }).select().single();
  if (error) throw error;
  return data;
}

export async function loadSwimSessions(limit = 40) {
  const { data, error } = await supabase
    .from('swim_sessions').select('*')
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function deleteSwimSession(id) {
  const { error } = await supabase.from('swim_sessions').delete().eq('id', id);
  if (error) throw error;
}

// ── RUNNING : intervalles & calories ─────────────────────────────────────────
// Segment : { label, reps, work_sec, speed_kmh, incline_pct, rest_sec, rest_speed_kmh }
export const RUN_PRESETS = {
  free: { label: 'Libre', run_type: null, intervals: [] },
  norwegian_4x4: {
    label: 'Norwegian 4x4', run_type: 'intervals',
    intervals: [
      { label: 'Échauffement',          reps: 1, work_sec: 600, speed_kmh: 8,  incline_pct: 1, rest_sec: 0,   rest_speed_kmh: 0 },
      { label: '4 min à 85–95 % FCmax', reps: 4, work_sec: 240, speed_kmh: 12, incline_pct: 1, rest_sec: 180, rest_speed_kmh: 6.5 },
      { label: 'Retour au calme',       reps: 1, work_sec: 300, speed_kmh: 6,  incline_pct: 0, rest_sec: 0,   rest_speed_kmh: 0 },
    ],
  },
  incline_walk: {
    label: 'Marche inclinée tapis', run_type: 'incline_walk',
    intervals: [
      { label: 'Marche inclinée', reps: 1, work_sec: 1800, speed_kmh: 5.5, incline_pct: 12, rest_sec: 0, rest_speed_kmh: 0 },
    ],
  },
  custom_intervals: {
    label: 'Intervalles', run_type: 'intervals',
    intervals: [
      { label: 'Fractionné', reps: 6, work_sec: 60, speed_kmh: 14, incline_pct: 1, rest_sec: 90, rest_speed_kmh: 6 },
    ],
  },
};

/** Coût net (kcal/min) selon les équations ACSM (marche < 8 km/h, course au-delà). */
export function acsmNetKcalPerMin(speedKmh, inclinePct, weightKg) {
  if (!speedKmh || !weightKg) return 0;
  const S = speedKmh * 1000 / 60;            // m/min
  const G = (inclinePct || 0) / 100;
  const vo2net = speedKmh < 8 ? 0.1 * S + 1.8 * S * G : 0.2 * S + 0.9 * S * G; // ml/kg/min (sans le repos 3,5)
  return vo2net * weightKg / 1000 * 5;       // ≈ 5 kcal par litre d'O2
}

export function intervalsTotals(intervals = []) {
  let sec = 0, km = 0;
  intervals.forEach((s, i) => {
    const reps = Math.max(1, parseInt(s.reps, 10) || 1);
    const w = Number(s.work_sec) || 0, r = Number(s.rest_sec) || 0;
    const restCount = reps - 1; // récupération entre les répétitions
    sec += reps * w + restCount * r;
    km += reps * w * (Number(s.speed_kmh) || 0) / 3600 + restCount * r * (Number(s.rest_speed_kmh) || 0) / 3600;
  });
  return { duration_sec: Math.round(sec), distance_km: Math.round(km * 100) / 100 };
}

/**
 * Calories estimées selon le poids. Avec intervalles (vitesse/pente) : ACSM
 * segment par segment ; sinon coût net de course ≈ poids × km × 1,036.
 */
export function estimateRunKcal({ weightKg, distanceKm, intervals = [] }) {
  if (!weightKg) return null;
  const withSpeed = (intervals || []).filter(s => Number(s.speed_kmh) > 0 && Number(s.work_sec) > 0);
  if (withSpeed.length) {
    let kcal = 0;
    withSpeed.forEach((s, i) => {
      const reps = Math.max(1, parseInt(s.reps, 10) || 1);
      const restCount = reps - 1;
      kcal += reps * (Number(s.work_sec) / 60) * acsmNetKcalPerMin(Number(s.speed_kmh), Number(s.incline_pct), weightKg);
      if (Number(s.rest_sec) > 0 && Number(s.rest_speed_kmh) > 0) {
        kcal += restCount * (Number(s.rest_sec) / 60) * acsmNetKcalPerMin(Number(s.rest_speed_kmh), 0, weightKg);
      }
    });
    return Math.round(kcal);
  }
  if (!distanceKm) return null;
  return Math.round(weightKg * distanceKm * 1.036);
}

// ── Habitude RUN / CARDIO 5 km ───────────────────────────────────────────────
/** Coche l'habitude si le seuil est atteint. Renvoie true si cochée. */
export async function autoCheckCardioHabit({ kind, dateStr, distanceM = 0, distanceKm = 0, label }) {
  const ok = kind === 'swim' ? distanceM >= SWIM_HABIT_MIN_M : distanceKm >= RUN_HABIT_MIN_KM;
  if (!ok) return false;
  const note = label || (kind === 'swim'
    ? `Natation ${Math.round(distanceM)} m`
    : `Course ${String(Math.round(distanceKm * 10) / 10).replace('.', ',')} km`);
  try {
    const { markCardioHabit } = await import('./habits-data.js');
    const log = await markCardioHabit(dateStr || TZ.todayStr(), note);
    return !!log;
  } catch (e) {
    console.warn('autoCheckCardioHabit failed', e);
    return false;
  }
}

// ── Graphique de progression (SVG) ───────────────────────────────────────────
/**
 * points : [{ date, value }] (ordre chronologique). invert : true pour une allure
 * (plus bas = meilleur). fmt : formatage des valeurs.
 */
export function progressChartSvg(points, { color = '#d4a853', grid = 'rgba(255,255,255,0.08)', text = '#8a8780', fmt = v => String(v), invert = false } = {}) {
  if (!points || !points.length) return '';
  const W = 320, H = 130, L = 44, R = 8, T = 10, B = 22;
  const vals = points.map(p => p.value);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max === min) { min = min * 0.9; max = max * 1.1 || 1; }
  const pad = (max - min) * 0.1; min -= pad; max += pad;
  const x = i => L + (points.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (points.length - 1));
  const y = v => {
    const t = (v - min) / (max - min);
    return T + (invert ? t : 1 - t) * (H - T - B);
  };
  let s = '';
  [0, 0.5, 1].forEach(f => {
    const v = min + (max - min) * f;
    const yy = y(v);
    s += `<line x1="${L}" x2="${W - R}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${grid}" stroke-width="1"/>`;
    s += `<text x="${L - 6}" y="${(yy + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="${text}">${fmt(v)}</text>`;
  });
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  if (points.length > 1) s += `<polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  points.forEach((p, i) => {
    s += `<circle cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="${i === points.length - 1 ? 3.5 : 2.5}" fill="${color}"/>`;
  });
  const first = points[0].date, last = points[points.length - 1].date;
  s += `<text x="${L}" y="${H - 6}" font-size="9" fill="${text}">${TZ.fmtFr(first, { day: 'numeric', month: 'short' })}</text>`;
  if (points.length > 1) s += `<text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="9" fill="${text}">${TZ.fmtFr(last, { day: 'numeric', month: 'short' })}</text>`;
  const tips = points.map((p, i) => ({ x: x(i), y: y(p.value), t: `${TZ.fmtFr(p.date, { day: 'numeric', month: 'short' })} · ${fmt(p.value)}` }));
  return `<svg viewBox="0 0 ${W} ${H}" ${scrubAttr(tips)} width="100%" style="display:block;overflow:visible" role="img">${s}</svg>`;
}
