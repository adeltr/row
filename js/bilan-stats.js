// ── Chiffres d'une période (mois ou année) ─────────────────────
// Fonctions pures. null = rien de noté : jamais un zéro inventé.
import * as TZ from './tz.js';

const sum = (a, f) => a.reduce((n, x) => n + (Number(f(x)) || 0), 0);
const avg = (rows, k) => { const l = rows.filter(r => r[k] != null); return l.length ? { v: sum(l, r => r[k]) / l.length, n: l.length } : null; };

export const monthRange = ym => { const [y, m] = ym.split('-').map(Number); return [ym + '-01', `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`]; };
export const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };

/** Meilleure répétition estimée par exercice, séries chargées seulement. */
function bests(sets) {
  const o = {};
  sets.forEach(s => { if (s.weight > 0 && (!o[s.name] || s.e1 > o[s.name].e1)) o[s.name] = s; });
  return o;
}

export function periodStats(d, from, to) {
  const end = to < d.today ? to : d.today, dans = x => x >= from && x <= end;
  const se = d.sessions.filter(s => dans(s.date)), sets = d.sets.filter(s => dans(s.date));
  const sports = {};
  se.forEach(s => { const x = sports[s.sport] ||= { n: 0, min: 0, blind: 0, km: 0 }; x.n++; if (s.min == null) x.blind++; else x.min += s.min; x.km += s.km || 0; });
  const known = se.filter(s => s.min != null);

  // Force : meilleur de la période face au meilleur d'avant, sur les exercices communs
  const now = bests(sets), avant = bests(d.sets.filter(s => s.date < from));
  const force = Object.keys(now).filter(n => avant[n]).map(n => ({ name: n, now: now[n].e1, before: avant[n].e1, date: now[n].date })).sort((a, b) => b.now / b.before - a.now / a.before);

  const w = d.weights.filter(x => dans(x.date)), nut = d.nutDays.filter(x => dans(x.date)), he = d.health.filter(x => dans(x.date)), sl = d.sleep.filter(x => dans(x.date));

  // Habitudes : un jour « suivi » = au moins une habitude notée ce jour-là.
  // Les jours où rien n'a été noté ne comptent pas comme des échecs.
  const hl = d.habitLogs.filter(l => dans(l.date)), suivis = [...new Set(hl.map(l => l.date))];
  const habits = d.habits.map(h => {
    const mine = d.habitFirst[h.id]; if (!mine) return null;
    const done = hl.filter(l => l.habit_id === h.id && l.completed).length, of = suivis.filter(x => x >= mine).length;
    return of && (h.active || done) ? { id: h.id, name: h.name, done, of, rate: done / of } : null;
  }).filter(Boolean).sort((a, b) => b.rate - a.rate);

  const money = {};
  d.cash.forEach(e => {
    const ym = `${e.year}-${String(e.month).padStart(2, '0')}`; if (ym < from.slice(0, 7) || ym > to.slice(0, 7)) return;
    const own = e.entered_amount != null && e.entered_currency, cur = own ? e.entered_currency : 'CHF', v = Number(own ? e.entered_amount : e.amount) || 0;
    const m = money[cur] ||= { in: 0, out: 0, cats: {} };
    if (e.direction === 'income') m.in += v; else m.out += v;
    const c = m.cats[e.category] ||= { in: 0, out: 0 }; c[e.direction === 'income' ? 'in' : 'out'] += v;
  });

  const r = {
    from, to, end, future: from > d.today, open: to >= d.today && from <= d.today,
    n: se.length, sports, sportDays: new Set(se.map(s => s.date)).size,
    min: known.length ? sum(known, s => s.min) : null, blind: se.length - known.length,
    km: se.some(s => s.km) ? sum(se, s => s.km) : null,
    vol: sets.length ? sum(sets, s => s.weight * s.reps) : null, sets: sets.length, force,
    weight: w.length ? { start: w[0], end: w.at(-1), n: w.length, delta: w.length > 1 ? w.at(-1).kg - w[0].kg : null } : null,
    sleep: avg(sl, 'hours'), nights: sl.length, steps: avg(he, 'steps'), hr: avg(he, 'resting_hr'), hrv: avg(he, 'hrv'),
    kcal: avg(nut, 'k'), prot: avg(nut, 'p'),
    habits, tracked: suivis.length, habitRate: habits.length ? sum(habits, h => h.done) / sum(habits, h => h.of) : null,
    money: Object.keys(money).length ? money : null,
  };
  r.empty = !r.n && !r.weight && !r.nights && !he.length && !nut.length && !r.tracked && !r.money;
  return r;
}

/** Première année où il y a quelque chose, pour borner la navigation. */
export function firstYear(d) {
  const ds = [d.sessions.at(-1)?.date, d.weights[0]?.date, d.nutDays[0]?.date, d.health[0]?.date, d.sleep[0]?.date, d.habitLogs[0]?.date, d.cash[0] && String(d.cash[0].year)].filter(Boolean).map(x => +x.slice(0, 4));
  return Math.min(d.year, ...ds);
}
