// ── Fuseau horaire de l'app : America/Toronto (= heure de Montréal) ──────────
// Toutes les dates « jour » (YYYY-MM-DD) de l'app passent par ce module, pour
// qu'à 19 h à Montréal on reste bien sur le jour courant (et pas le lendemain UTC).
//
// Les chaînes YYYY-MM-DD sont manipulées en arithmétique de calendrier pure
// (UTC midi) : aucune dépendance au fuseau de l'appareil.

export const APP_TZ = 'America/Toronto';

const _ymdFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
});
const _partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TZ, hour12: false,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** Date « jour » (YYYY-MM-DD) à Toronto pour un instant donné (défaut : maintenant). */
export function dateStr(date = new Date()) {
  const parts = {};
  _ymdFmt.formatToParts(date).forEach(p => { parts[p.type] = p.value; });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Aujourd'hui à Toronto. */
export function todayStr() { return dateStr(new Date()); }

/** Heure/minute/seconde actuelles à Toronto. */
export function nowParts(date = new Date()) {
  const p = {};
  _partsFmt.formatToParts(date).forEach(x => { p[x.type] = x.value; });
  return {
    year: +p.year, month: +p.month, day: +p.day,
    hour: (+p.hour) % 24, minute: +p.minute, second: +p.second,
  };
}

/** Objet Date dont les accesseurs locaux (getHours, getDate…) donnent l'heure de
 *  Toronto, quel que soit le fuseau de l'appareil. Pour l'affichage et les clés
 *  de jour seulement — pas pour enregistrer un instant (toISOString). */
export function nowLocal() {
  const p = nowParts();
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** Heure décimale à Toronto (ex. 19.5 pour 19 h 30). */
export function nowHour() {
  const p = nowParts();
  return p.hour + p.minute / 60;
}

function _toUTCNoon(str) {
  const [y, m, d] = String(str).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}
function _fromUTC(dt) {
  return dt.getUTCFullYear() + '-' +
    String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
    String(dt.getUTCDate()).padStart(2, '0');
}

/** Ajoute n jours à une date YYYY-MM-DD. */
export function addDays(str, n) {
  const dt = _toUTCNoon(str);
  dt.setUTCDate(dt.getUTCDate() + n);
  return _fromUTC(dt);
}

/** Jour de semaine JS (0 = dimanche … 6 = samedi) d'une date YYYY-MM-DD. */
export function dayOfWeek(str) { return _toUTCNoon(str).getUTCDay(); }

/** Lundi de la semaine contenant str. */
export function mondayOf(str) {
  return addDays(str, -((dayOfWeek(str) + 6) % 7));
}

/** Dimanche de la semaine contenant str (semaine lundi → dimanche). */
export function sundayOf(str) { return addDays(mondayOf(str), 6); }

/** Nombre de jours entre a et b (b − a). */
export function diffDays(a, b) {
  return Math.round((_toUTCNoon(b) - _toUTCNoon(a)) / 86400000);
}

/** Objet Date (UTC midi) — pratique pour toLocaleDateString(..., {timeZone:'UTC'}). */
export function toDate(str) { return _toUTCNoon(str); }

/** Formatage français d'une date YYYY-MM-DD. */
export function fmtFr(str, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return _toUTCNoon(str).toLocaleDateString('fr-CA', { ...opts, timeZone: 'UTC' });
}

/** Liste des n derniers jours (du plus récent au plus ancien), aujourd'hui inclus. */
export function lastNDays(n, from = todayStr()) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(addDays(from, -i));
  return out;
}

// Exposition pour les scripts non-module (topbar.js, time-blocking.js…)
if (typeof window !== 'undefined') {
  window.AllInTZ = { nowLocal, APP_TZ, dateStr, todayStr, nowParts, nowHour, addDays, dayOfWeek, mondayOf, sundayOf, diffDays, toDate, fmtFr, lastNDays };
}
