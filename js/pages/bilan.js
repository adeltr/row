// bilan.html — les écrans du bilan.
// Règle : une carte sans donnée réelle n'est pas affichée. Aucun chiffre inventé.
import { requireAuth } from '../auth.js';
import { initUserMenu } from '../user-menu.js';
import * as TZ from '../tz.js';
import { computeDailyTargets, isProfileComplete, PROTEIN_FIXED_G, projectGoalDate } from '../nutrition-data.js';
import { loadBilan, loadCurrency, MUSCLES, SPORTS } from '../bilan-data.js';
import { periodStats, monthRange, shiftMonth, firstYear } from '../bilan-stats.js';
import { countUp, scrubAttr } from '../ios-ui.js';
import { CHAMPS } from '../vision-data.js';
import { modifierVision, importerVision } from '../vision-ui.js';
import { ouvrirJour } from '../saisie-ui.js';

await requireAuth();
initUserMenu();

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (v, d = 0) => Number(v).toLocaleString('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
const day = (s, o = { day: 'numeric', month: 'short' }) => TZ.fmtFr(s, o);
const plur = (n, w) => `${nf(n)} ${w}${n > 1 ? 's' : ''}`;
const hm = min => { const m = Math.round(min); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
const pace = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const sum = (a, f = x => x) => a.reduce((n, x) => n + (Number(f(x)) || 0), 0);
const group = (a, f) => a.reduce((o, x) => { (o[f(x)] ||= []).push(x); return o; }, {});
const C = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
const SPORT_COLOR = { muscu: C[0], course: C[1], natation: C[2], stretching: C[3] };
const LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

const I = d => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  muscu: I('<path d="M2 10v4M5 7v10M19 7v10M22 10v4M5 12h14"/>'),
  course: I('<circle cx="15" cy="4.5" r="1.8"/><path d="M6 21l3.5-5.5L13 17l-1 5M9 11l3-3.5 3.5 2 1.5 2.5h3M9.500 15.5l2.500-7.500M4 12l2.500-4 4-.5"/>'),
  natation: I('<circle cx="17.500" cy="7" r="1.800"/><path d="M3 17c1.500 1.300 3 1.300 4.500 0s3-1.300 4.500 0 3 1.300 4.500 0 3-1.300 4.500 0M5 13l6-4.500 4 4.500"/>'),
  stretching: I('<circle cx="12" cy="4.500" r="1.800"/><path d="M12 7v6M4 9l8-1 8 1M12 13l-6 7M12 13l6 7"/>'),
};

// Largeur interne des graphiques : proche de la largeur réelle, pour que le texte reste lisible
const phone = () => innerWidth <= 640;
const WIDE = () => phone() ? 320 : 520, SMALL = () => phone() ? 320 : 270;

// ── Briques ──────────────────────────────────────────────────────
function card({ title, pill, num, unit, sub, body = '', src, cls = '' }) {
  return `<article class="gl-card gl-enter ${cls}"><div class="gl-top"><h3>${esc(title)}</h3>${pill ? `<span class="gl-pill">${esc(pill)}</span>` : ''}</div>
    ${num != null ? `<div class="gl-num">${num}${unit ? `<small>${esc(unit)}</small>` : ''}</div>` : ''}${sub ? `<p class="gl-sub">${esc(sub)}</p>` : ''}
    ${body ? `<div class="gl-body${body.startsWith('<div class="gl-meter') || body.startsWith('<ul') ? ' top' : ''}">${body}</div>` : ''}${src ? `<div class="gl-src">${esc(src)}</div>` : ''}</article>`;
}
const up = (v, d = 0) => `<span data-up="${v}" data-dec="${d}">${nf(v, d)}</span>`;

/** Courbes : series = [{ name, color, pts: [{ d: 'YYYY-MM-DD', v }] }] sur un axe de dates commun. */
function lines(series, { fmt = v => nf(v), h = 130, goal = null, invert = false, zero = false, w: W = WIDE() } = {}) {
  series = series.filter(s => s.pts.length > 1);
  if (!series.length) return '';
  const P = 8, B = 18, ds = [...new Set(series.flatMap(s => s.pts.map(p => p.d)))].sort();
  const vs = series.flatMap(s => s.pts.map(p => p.v)); if (goal != null) vs.push(goal); if (zero) vs.push(0);
  let lo = Math.min(...vs), hi = Math.max(...vs); if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const span = Math.max(1, TZ.diffDays(ds[0], ds[ds.length - 1]));
  const x = d => P + TZ.diffDays(ds[0], d) / span * (W - 2 * P);
  const y = v => { const t = (v - lo) / (hi - lo); return P + (invert ? t : 1 - t) * (h - P - B); };
  const pts = ds.map(d => { const hit = series.map(s => [s, s.pts.find(p => p.d === d)]).filter(a => a[1]); return { x: x(d), y: Math.min(...hit.map(a => y(a[1].v))), t: `${day(d)} · ${hit.map(([s, p]) => (series.length > 1 ? s.name + ' ' : '') + fmt(p.v)).join(' · ')}` }; });
  return `<svg viewBox="0 0 ${W} ${h}" ${scrubAttr(pts)} role="img" aria-label="${esc(series.map(s => s.name).join(', '))}">
    ${goal != null ? `<line x1="${P}" x2="${W - P}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--c4)" stroke-width="1.5" stroke-dasharray="5 5"/>` : ''}
    ${series.map(s => `<polyline class="gl-draw" pathLength="1" points="${s.pts.map(p => `${x(p.d).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${x(s.pts.at(-1).d).toFixed(1)}" cy="${y(s.pts.at(-1).v).toFixed(1)}" r="4" fill="${s.color}"/>`).join('')}
    <text x="${P}" y="${h - 2}">${day(ds[0])}</text><text x="${W - P}" y="${h - 2}" text-anchor="end">${day(ds.at(-1))}</text></svg>`;
}
/** Barres : items = [{ l, v, t, hot }] ou empilées avec seg = [{ v, c }]. */
function bars(items, { h = 130, goal = null, w: W = WIDE() } = {}) {
  const B = 18, max = Math.max(goal || 0, ...items.map(i => i.v), 1e-9), w = W / items.length, bw = Math.min(46, w * .62);
  const y = v => (h - B - 6) * (1 - v / max) + 6;
  return `<svg viewBox="0 0 ${W} ${h}" role="img">${goal ? `<line x1="0" x2="${W}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--c4)" stroke-width="1.5" stroke-dasharray="5 5"/>` : ''}
    ${items.map((it, i) => { let base = 0; const cx = w * i + w / 2; return `<g data-tip="${esc(it.t)}" class="gl-grow" style="animation-delay:${i * 25}ms"><rect x="${w * i}" y="0" width="${w}" height="${h - B}" fill="transparent"/>
      ${(it.seg || [{ v: it.v, c: it.hot ? 'var(--c2)' : 'var(--c1)' }]).filter(s => s.v > 0).map(s => { const top = y(base + s.v), bot = y(base); base += s.v; return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, bot - top - (it.seg ? 1.5 : 0)).toFixed(1)}" rx="${Math.min(6, bw / 3).toFixed(1)}" fill="${s.c}"/>`; }).join('')}</g>
      <text x="${cx}" y="${h - 2}" text-anchor="middle">${esc(it.l)}</text>`; }).join('')}</svg>`;
}
function donut(parts, center) {
  const tot = sum(parts, p => p.v); let a = 0;
  return `<svg viewBox="0 0 120 120" style="max-width:170px" role="img"><g transform="rotate(-90 60 60)">${parts.map(p => { const f = p.v / tot * 100, s = `<circle data-tip="${esc(p.t)}" cx="60" cy="60" r="46" fill="none" stroke="${p.c}" stroke-width="15" pathLength="100" stroke-dasharray="${Math.max(.6, f - 1.2)} 100" stroke-dashoffset="${-a}"/>`; a += f; return s; }).join('')}</g>
    <text x="60" y="66" text-anchor="middle" style="font-size:18px;fill:var(--text-primary)">${esc(center)}</text></svg>`;
}
const legend = items => `<div class="gl-legend">${items.map(i => `<span><i style="background:${i.c}"></i>${esc(i.l)}</span>`).join('')}</div>`;
const meters = items => { const m = Math.max(...items.map(i => i.v)); return items.map(i => `<div class="gl-meter" data-tip="${esc(i.t)}"><span>${esc(i.l)}</span><div class="gl-bar"><i style="width:${i.v / m * 100}%"></i></div><b>${esc(i.s ?? nf(i.v))}</b></div>`).join(''); };
const rows = list => `<ul class="gl-rows">${list.map(r => `<li${r.jour ? ` data-jour="${r.jour}" role="button" tabindex="0"` : ''}>${r.ic || ''}<div class="t"><b>${esc(r.t)}</b>${r.s ? `<span>${esc(r.s)}</span>` : ''}</div>${r.v ? `<div class="v">${esc(r.v)}</div>` : ''}</li>`).join('')}</ul>`;

/** Lundis des n dernières semaines, du plus ancien au plus récent. */
const mondays = (n, today) => Array.from({ length: n }, (_, i) => TZ.addDays(TZ.mondayOf(today), -7 * (n - 1 - i)));
const inWeek = (d, m) => d >= m && d <= TZ.addDays(m, 6);
const empty = (t, p, href, cta) => ({ head: [t, ''], facts: [], html: `<div class="gl-card bl-empty"><h3>${esc(t)}</h3><p>${esc(p)}</p>${href ? `<p style="margin-top:14px"><a href="${href}">${esc(cta)}</a></p>` : ''}</div>` });

// ── Force ────────────────────────────────────────────────────────
const BODY = `<path d="M60 6c7 0 11 5 11 12 0 6-3 10-6 12v5c9 3 18 4 21 12 3 9 4 22 7 34 2 9 5 17 6 25l-6 2c-4-9-8-18-10-28-1-6-3-11-4-16-1 11-3 20-2 30 1 12 3 26 1 40-2 13-3 22-3 34 0 10 1 18 0 26h-9c-1-12-3-22-4-34-1-13-1-26-2-36h0c-1 10-1 23-2 36-1 12-3 22-4 34h-9c-1-8 0-16 0-26 0-12-1-21-3-34-2-14 0-28 1-40 1-10-1-19-2-30-1 5-3 10-4 16-2 10-6 19-10 28l-6-2c1-8 4-16 6-25 3-12 4-25 7-34 3-8 12-9 21-12v-5c-3-2-6-6-6-12 0-7 4-12 11-12z" fill="var(--row)" stroke="rgba(255,255,255,.22)" stroke-width=".8"/>`;
const mir = (m, d) => [[m, d, ''], [m, d, ' transform="translate(120 0) scale(-1 1)"']];
const FRONT = [...mir('epaules', 'M42 38c-7 1-12 5-13 13 4 1 9-2 12-6z'), ...mir('pecs', 'M58 42c-6-3-12-2-16 3 0 7 4 12 9 12 4 0 7-2 7-5z'), ...mir('biceps', 'M29 54c-3 5-4 12-4 18 4 1 7-1 8-5 1-5 1-9 0-13z'),
  ...mir('avantbras', 'M24 75c-3 7-5 14-7 22l4 1c4-6 8-13 9-21z'), ['abdos', 'M52 61h16c1 13 0 25-3 35h-10c-3-10-4-22-3-35z', ''], ...mir('quads', 'M43 106c-3 14-1 28 4 40 5 0 8-3 9-9 1-11 1-20 1-29-4-3-10-4-14-2z'), ...mir('mollets', 'M46 156c-2 9-1 18 2 27 3-1 5-4 5-9 1-6 0-13-1-18z')];
const BACK = [['trapezes', 'M60 34c-4 3-10 4-14 6 5 3 10 8 14 18 4-10 9-15 14-18-4-2-10-3-14-6z', ''], ...mir('epaules', 'M42 40c-7 1-12 5-13 13 5 0 10-2 13-7z'), ...mir('triceps', 'M29 55c-3 5-5 12-4 18 4 1 7-1 8-5 1-5 1-9 0-13z'), ...mir('avantbras', 'M24 75c-3 7-5 14-7 22l4 1c4-6 8-13 9-21z'),
  ...mir('dos', 'M43 48c-2 10 0 22 6 31 4-1 7-4 9-9 0-7-1-12-4-16-3-3-7-5-11-6z'), ['lombaires', 'M53 80c4-1 10-1 14 0 1 6 1 10 0 14h-14c-1-4-1-8 0-14z', ''], ...mir('fessiers', 'M58 98c-7-2-14 1-16 7 1 8 5 12 10 12 4 0 6-3 6-7z'), ...mir('ischios', 'M43 119c-1 11 1 21 5 30 5-1 8-4 8-10 1-8 1-14 1-20-4 2-10 2-14 0z'), ...mir('mollets', 'M45 154c-2 9-1 17 3 25 4-1 6-5 6-10 0-6-1-11-2-15z')];
function bodyMap(count) {
  const max = Math.max(1, ...Object.values(count));
  const fig = (list, cap) => `<figure><svg viewBox="8 0 104 214" role="img" aria-label="${cap}">${BODY}${list.map(([m, d, tr]) => { const n = count[m] || 0; return `<path d="${d}"${tr} data-tip="${MUSCLES[m]} · ${plur(n, 'série')}" fill="${n ? 'var(--c2)' : 'rgba(255,255,255,.10)'}" fill-opacity="${n ? (.3 + .7 * n / max).toFixed(2) : 1}" stroke="rgba(8,13,22,.5)" stroke-width=".6"/>`; }).join('')}</svg><figcaption>${cap}</figcaption></figure>`;
  return `<div class="bl-bodies">${fig(FRONT, 'Face')}${fig(BACK, 'Dos')}</div>`;
}
function force(d) {
  if (!d.sets.length) return empty('Aucune série enregistrée', 'Note tes séries dans Gym : la carte des muscles et tes charges apparaîtront ici.', 'gym.html', 'Ouvrir Gym');
  const from = TZ.addDays(d.today, -27), s28 = d.sets.filter(s => s.date >= from), cnt = {}, un = new Set();
  s28.forEach(s => { if (s.muscle) cnt[s.muscle] = (cnt[s.muscle] || 0) + 1; else un.add(s.name); });
  const byEx = group(d.sets.filter(s => s.weight > 0), s => s.name);
  const lifts = Object.entries(byEx).map(([name, l]) => { const days = Object.entries(group(l, s => s.date)).map(([dt, a]) => ({ d: dt, v: Math.max(...a.map(s => s.e1)) })); const best = l.reduce((a, b) => b.e1 > a.e1 ? b : a); return { name, days, best }; }).sort((a, b) => b.days.length - a.days.length);
  const main = lifts.filter(l => l.days.length > 1).slice(0, 4), top = [...lifts].sort((a, b) => b.best.e1 - a.best.e1)[0];
  const weeks = mondays(8, d.today).map(m => { const a = d.sets.filter(s => inWeek(s.date, m)); return { m, v: sum(a, s => s.weight * s.reps), n: a.length }; });
  const ranked = Object.entries(cnt).sort((a, b) => b[1] - a[1]), days28 = new Set(s28.map(s => s.date)).size, next = d.active?.todaySession, out = [];
  if (ranked.length) out.push(card({ title: 'Muscles travaillés', pill: '28 jours', num: up(s28.length), unit: 'séries', cls: 'w2 h2', body: bodyMap(cnt), sub: un.size ? `Muscle principal déduit du nom. Non reconnus : ${[...un].slice(0, 3).join(', ')}${un.size > 3 ? '…' : ''}` : 'Muscle principal, déduit du nom de l’exercice', src: 'Gym · séries enregistrées' }));
  if (main.length) out.push(card({ title: 'Force estimée sur 1 répétition', pill: 'Epley', cls: 'w2', body: lines(main.map((l, i) => ({ name: l.name, color: C[i], pts: l.days })), { fmt: v => nf(v, 0) + ' ' + d.units }) + legend(main.map((l, i) => ({ l: `${l.name} · ${nf(l.days.at(-1).v)} ${d.units}`, c: C[i] }))), src: 'Gym · meilleure série de chaque jour' }));
  if (top) out.push(card({ title: 'Meilleure charge', pill: day(top.best.date), num: up(top.best.weight, top.best.weight % 1 ? 1 : 0), unit: `${d.units} × ${top.best.reps}`, sub: top.name, body: `<p class="gl-sub">Soit environ ${nf(top.best.e1)} ${d.units} sur 1 répétition.</p>`, src: 'Gym' }));
  if (weeks.some(w => w.v)) out.push(card({ title: 'Volume par semaine', pill: '8 semaines', num: up(weeks.at(-1).v), unit: `${d.units} cette semaine`, body: bars(weeks.map((w, i) => ({ l: day(w.m, { day: 'numeric' }) , v: w.v, hot: i === 7, t: `Semaine du ${day(w.m)} · ${nf(w.v)} ${d.units} · ${plur(w.n, 'série')}` })), { w: SMALL() }), src: 'Gym · charge × répétitions' }));
  if (ranked.length) out.push(card({ title: 'Séries par muscle', pill: '28 jours', cls: next ? 'w2' : 'w4', body: meters(ranked.map(([m, v]) => ({ l: MUSCLES[m], v, t: `${MUSCLES[m]} · ${plur(v, 'série')}, soit ${nf(v / 4, 1)} par semaine` }))), src: 'Gym' }));
  if (next) out.push(card({ title: 'Séance du jour', pill: d.active.program?.name, cls: 'w2', body: `<div class="gl-num" style="font-size:26px">${esc(next.name)}</div>` + rows((next.exercises || []).slice(0, 6).map(e => ({ ic: ICON.muscu, t: e.name, v: `${e.target_sets} × ${e.target_reps}` }))), src: 'Programme actif' }));
  const untouched = Object.keys(MUSCLES).filter(m => !cnt[m]);
  return { head: ranked.length ? [`${MUSCLES[ranked[0][0]]} en tête,`, ranked.length > 1 ? `${MUSCLES[ranked.at(-1)[0]].toLowerCase()} en retrait.` : 'le reste attend.'] : ['Pas de séance', 'depuis 28 jours.'],
    facts: [plur(s28.length, 'série'), plur(days28, 'jour') + ' de muscu', untouched.length ? plur(untouched.length, 'muscle') + ' sans série' : 'tous les muscles touchés'], html: out.join('') };
}

// ── Séances ──────────────────────────────────────────────────────
function detail(s, u) { return [s.sport === 'muscu' ? (s.sets ? plur(s.sets, 'série') : '') : s.km ? (s.sport === 'natation' ? `${nf(s.km * 1000)} m` : `${nf(s.km, 1)} km`) : '', s.pace ? `${pace(s.pace)} /km` : '', s.vol ? `${nf(s.vol)} ${u}` : ''].filter(Boolean).join(' · '); }
const runName = t => ({ easy: 'Course facile', long: 'Sortie longue', tempo: 'Tempo', threshold: 'Seuil', intervals: 'Intervalles', recovery: 'Récupération', race: 'Compétition', incline_walk: 'Marche inclinée', norwegian_4x4: 'Norwegian 4x4', free: 'Course', fartlek: 'Fartlek', hill_repeats: 'Côtes', custom_intervals: 'Intervalles' }[t] || t);
const sName = s => s.sport === 'course' ? runName(s.title) : s.title;
let runPick = 0;
function runDetail(d) {
  const l = d.sessions.filter(s => s.sport === 'course').slice(0, 3); if (!l.length) return '';
  const s = l[Math.min(runPick, l.length - 1)], r = s.raw, sp = (Array.isArray(r.splits) ? r.splits : []).filter(x => x.pace_sec > 0);
  const facts = [['Distance', `${nf(s.km, 2)} km`], s.min != null && ['Temps', hm(s.min) + (s.odd ? ' · à vérifier' : '')], s.pace && ['Allure', `${pace(s.pace)} /km`], r.avg_hr && ['Cardiaque moyen', `${r.avg_hr} bpm`], r.elevation_m && ['Dénivelé', `${nf(r.elevation_m)} m`], r.cadence && ['Cadence', `${r.cadence} pas/min`], r.calories_burned && ['Calories', `${nf(r.calories_burned)} kcal`], r.effort && ['Effort', `${r.effort} / 10`]].filter(Boolean);
  return card({ title: 'Mes dernières courses', pill: day(s.date), cls: 'w2 h2', num: esc(sName(s)), body: `<div class="bl-switch">${l.map((x, i) => `<button type="button" data-run="${i}" class="${x === s ? 'active' : ''}">${day(x.date)}</button>`).join('')}</div>
    ${sp.length > 1 ? bars(sp.map(x => ({ l: String(x.km), v: x.pace_sec, t: `Km ${x.km} · ${pace(x.pace_sec)} /km` }))) : ''}${rows(facts.map(([t, v]) => ({ t, v })))}`, src: s.src ? `Course · ${s.src}` : 'Course · saisi dans All In' });
}
function seances(d) {
  const from = TZ.addDays(d.today, -13), l = d.sessions.filter(s => s.date >= from), runs = d.sessions.filter(s => s.sport === 'course' && s.pace).slice(0, 14).reverse();
  if (!d.sessions.length) return empty('Aucune séance notée', 'Muscu, course, natation ou stretching : ta première séance apparaîtra ici.', 'gym.html', 'Ouvrir Gym');
  const mix = Object.entries(group(l, s => s.sport)).map(([k, a]) => ({ k, n: a.length, min: sum(a, s => s.min), v: a.length, c: SPORT_COLOR[k] })).sort((a, b) => b.v - a.v);
  const known = sum(l, s => s.min), blind = l.filter(s => s.min == null).length, out = [];
  if (l.length) out.push(card({ title: 'Séances récentes', pill: '14 jours', cls: 'w2 h2', num: up(l.length), unit: l.length > 1 ? 'séances' : 'séance', body: rows(l.slice(0, 7).map(s => ({ jour: s.date, ic: ICON[s.sport], t: sName(s), s: [day(s.date, { weekday: 'short', day: 'numeric' }), detail(s, d.units), s.odd && 'à vérifier', s.src].filter(Boolean).join(' · '), v: s.min ? hm(s.min) : '' }))), src: 'Touche une séance pour la modifier' }));
  if (mix.length) out.push(card({ title: 'Répartition par sport', pill: '14 jours', body: `<div style="display:flex;justify-content:center">${donut(mix.map(m => ({ v: m.v, c: m.c, t: `${SPORTS[m.k]} · ${plur(m.n, 'séance')}${m.min ? ' · ' + hm(m.min) : ''}` })), String(l.length))}</div>${legend(mix.map(m => ({ l: `${SPORTS[m.k]} ${m.n}`, c: m.c })))}`, src: 'En nombre de séances' }));
  if (known) out.push(card({ title: 'Temps d’entraînement', pill: '14 jours', num: hm(known), sub: blind ? `${plur(blind, 'séance')} sans durée, non comptée${blind > 1 ? 's' : ''}` : 'Toutes les durées sont saisies', body: bars(TZ.lastNDays(14, d.today).slice().reverse().map(x => { const v = sum(l.filter(s => s.date === x), s => s.min); return { l: day(x, { day: 'numeric' }), v, hot: x === d.today, t: `${day(x)} · ${v ? hm(v) : 'aucune durée'}` }; }), { w: SMALL() }), src: 'Durées saisies' }));
  out.push(runDetail(d));
  if (runs.length > 1) out.push(card({ title: 'Allure en course', pill: 'plus haut = plus rapide', cls: 'w2', num: pace(runs.at(-1).pace), unit: '/km', body: lines([{ name: 'Allure', color: C[1], pts: dedupe(runs.map(r => ({ d: r.date, v: r.pace }))) }], { fmt: v => pace(v) + ' /km', invert: true }), src: 'Course' }));
  const last = d.sessions[0], ago = TZ.diffDays(last.date, d.today);
  return { head: l.length ? [`${plur(l.length, 'séance')} en 14 jours,`, ago === 0 ? 'dont une aujourd’hui.' : ago === 1 ? 'la dernière hier.' : `la dernière il y a ${ago} jours.`] : ['Rien depuis 14 jours,', `dernière séance le ${day(last.date)}.`], facts: mix.map(m => `${SPORTS[m.k]} ${m.n}`), html: out.join('') };
}
const dedupe = pts => Object.values(pts.reduce((o, p) => { o[p.d] = p; return o; }, {}));

// ── Calendrier ───────────────────────────────────────────────────
let calMonth = TZ.todayStr().slice(0, 7), viewYear = +calMonth.slice(0, 4);
function calendrier(d) {
    const first = calMonth + '-01', start = TZ.mondayOf(first), by = group(d.sessions, s => s.date), sched = {};
  (d.active?.schedule || []).forEach(s => { const x = d.active.sessions.find(v => v.id === s.session_id); if (x) sched[s.day_of_week] = x.name; });
  const planned = dt => sched[(TZ.dayOfWeek(dt) + 6) % 7], races = group(d.races.filter(r => r.race_date), r => r.race_date);
  const dim = new Date(+calMonth.slice(0, 4), +calMonth.slice(5), 0).getDate(), cells = Math.ceil((TZ.diffDays(start, first) + dim) / 7) * 7;
  const grid = Array.from({ length: cells }, (_, i) => { const dt = TZ.addDays(start, i), out = !dt.startsWith(calMonth), done = by[dt] || [], pl = dt >= d.today && !done.length && planned(dt), rc = races[dt] || [];
    const tip = [day(dt, { weekday: 'long', day: 'numeric', month: 'long' }), ...done.map(s => sName(s) + (s.min ? ' ' + hm(s.min) : '')), pl && 'Prévu : ' + pl, ...rc.map(r => 'Course : ' + (r.name || r.race_name || 'objectif'))].filter(Boolean).join(' · ');
    return `<div class="d${out ? ' out' : ''}${dt === d.today ? ' now' : ''}"${dt <= d.today ? ` data-jour="${dt}" role="button" tabindex="0" aria-label="${esc(tip)}"` : ` data-tip="${esc(tip)}"`}><span>${+dt.slice(8)}</span>${done.slice(0, 3).map(s => `<span class="tag" style="background:${SPORT_COLOR[s.sport]};color:#0b111c">${SPORTS[s.sport]}</span>`).join('')}${rc.length ? '<span class="tag" style="background:var(--c4);color:#0b111c">Course</span>' : ''}${pl ? `<span class="tag plan">${esc(pl)}</span>` : ''}</div>`; }).join('');
  const inM = d.sessions.filter(s => s.date.startsWith(calMonth)), mon = TZ.mondayOf(d.today), wk = d.sessions.filter(s => inWeek(s.date, mon)), plan = Object.keys(sched).length;
  const [y, m] = calMonth.split('-').map(Number), next = Array.from({ length: 14 }, (_, i) => TZ.addDays(d.today, i)).filter(x => planned(x) && !(by[x] || []).length).slice(0, 4), race = d.races.find(r => r.race_date >= d.today);
  const out = [card({ title: 'Le mois', pill: plur(inM.length, 'séance'), cls: 'w4', body: `<div class="bl-nav" style="justify-content:center"><button type="button" data-cal="-1" aria-label="Mois précédent">‹</button><b>${MONTHS[m - 1]} ${y}</b><button type="button" data-cal="1" aria-label="Mois suivant">›</button></div>
    <div class="bl-cal">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<div class="h">${x}</div>`).join('')}${grid}</div>${legend([...Object.entries(SPORTS).map(([k, l]) => ({ l, c: SPORT_COLOR[k] }))])}`, src: 'Touche un jour pour voir, ajouter ou modifier' })];
  out.push(card({ title: 'Cette semaine', pill: 'depuis lundi', cls: 'w2', num: up(wk.length), unit: plan ? `sur ${plan} prévues` : wk.length > 1 ? 'séances' : 'séance', body: rows(wk.length ? wk.slice(0, 5).map(s => ({ jour: s.date, ic: ICON[s.sport], t: sName(s), s: day(s.date, { weekday: 'long' }), v: s.min ? hm(s.min) : '' })) : [{ t: 'Rien encore cette semaine' }]), src: 'Gym' }));
  if (next.length) out.push(card({ title: 'À venir', pill: d.active.program?.name, cls: 'w2', body: rows(next.map(x => ({ ic: ICON.muscu, t: planned(x), s: day(x, { weekday: 'long', day: 'numeric', month: 'short' }) }))), src: 'Programme actif' }));
  if (race) out.push(card({ title: 'Prochaine course', pill: day(race.race_date), cls: 'w2', num: up(TZ.diffDays(d.today, race.race_date)), unit: 'jours', sub: race.name || race.race_name || '', src: 'Objectifs de course' }));
  return { head: [`${plur(wk.length, 'séance')} cette semaine,`, plan ? `${plan} au programme.` : 'pas de programme actif.'], facts: [plur(inM.length, 'séance') + ` en ${MONTHS[m - 1]}`, plur(new Set(inM.map(s => s.date)).size, 'jour') + ' avec sport', race ? `course dans ${TZ.diffDays(d.today, race.race_date)} jours` : 'aucune course prévue'], html: out.join('') };
}

// ── Année ────────────────────────────────────────────────────────
/** Chaque ligne : libellé, valeur (null = rien de noté), affichage. */
const METRICS = [
  ['Séances', s => s.n || null, v => nf(v)], ['Jours de sport', s => s.sportDays || null, v => nf(v)], ['Durée', s => s.min, hm], ['Distance', s => s.km, v => nf(v, 1) + ' km'],
  ['Volume muscu', s => s.vol, (v, d) => `${nf(v)} ${d.units}`], ['Poids, fin', s => s.weight?.end.kg, v => nf(v, 1) + ' kg'], ['Sommeil', s => s.sleep?.v, v => hm(v * 60)], ['Pas par jour', s => s.steps?.v, v => nf(v)],
  ['Cœur au repos', s => s.hr?.v, v => nf(v) + ' bpm'], ['HRV', s => s.hrv?.v, v => nf(v) + ' ms'], ['Calories', s => s.kcal?.v, v => nf(v)], ['Protéines', s => s.prot?.v, v => nf(v) + ' g'], ['Habitudes', s => s.habitRate, v => nf(v * 100) + ' %'],
];
/** cols : [[titre, stats], …]. Une période sans données n'a pas de colonne. */
function compare(cols) {
  const c = cols.filter(([, s], i) => i === 0 || !s.empty), l = METRICS.map(([n, f, fmt]) => [n, c.map(([, s]) => { const v = f(s); return v == null ? null : fmt(v, data); })]).filter(([, v]) => v.some(x => x != null));
  if (!l.length) return '<p class="gl-sub">Sans données pour cette période. Ça ne veut pas dire que tu n’as rien fait : rien n’a été noté ici.</p>';
  return `<table class="bl-cmp"><thead><tr><th></th>${c.map(([t]) => `<th scope="col">${esc(t)}</th>`).join('')}</tr></thead><tbody>${l.map(([n, v]) => `<tr><th scope="row">${n}</th>${v.map(x => `<td${x == null ? ' class="no"' : ''}>${x ?? 'non noté'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const pager = (k, label, back, next) => `<div class="bl-nav" style="justify-content:center"><button type="button" data-${k}="-1" aria-label="Précédent"${back ? '' : ' disabled'}>‹</button><b>${esc(label)}</b><button type="button" data-${k}="1" aria-label="Suivant"${next ? '' : ' disabled'}>›</button></div>`;
function monthTiles(d, y) {
  return `<div class="bl-months">${MONTHS.map((n, i) => { const ym = `${y}-${String(i + 1).padStart(2, '0')}`, s = periodStats(d, ...monthRange(ym)), t = s.future ? 'à venir' : s.empty ? 'sans données' : s.n ? plur(s.n, 'séance') : 'sans séance notée'; return `<button type="button" data-mois="${ym}" class="${s.empty ? 'no' : ''}"><b>${n}</b><span>${t}</span></button>`; }).join('')}</div>`;
}
/** Les cartes communes à un mois et à une année. Pas de donnée, pas de carte. */
function periodCards(d, s) {
  const out = [], pts = d.weights.filter(x => x.date >= s.from && x.date <= s.end).map(x => ({ d: x.date, v: x.kg })), noted = (x, w) => `Sur ${plur(x.n, w)} noté${w === 'nuit' ? 'e' : ''}${x.n > 1 ? 's' : ''}`;
  const sp = Object.entries(s.sports).sort((a, b) => b[1].n - a[1].n);
  if (sp.length) out.push(card({ title: 'Par discipline', pill: plur(s.sportDays, 'jour') + ' de sport', cls: 'w2', body: rows(sp.map(([k, x]) => ({ ic: ICON[k], t: SPORTS[k], s: [x.min ? hm(x.min) : '', x.km ? (k === 'natation' ? `${nf(x.km * 1000)} m` : `${nf(x.km, 1)} km`) : '', x.blind ? `${x.blind} sans durée` : ''].filter(Boolean).join(' · '), v: String(x.n) }))), src: 'Toutes les séances' }));
  if (s.sets) out.push(card({ title: 'Volume muscu', pill: plur(s.sets, 'série'), cls: 'w2', num: up(s.vol), unit: d.units, body: s.force.length ? rows(s.force.slice(0, 5).map(f => { const p = (f.now / f.before - 1) * 100; return { t: f.name, s: `${nf(f.now)} ${d.units} sur 1 répétition, record d’avant ${nf(f.before)}`, v: `${p >= 0 ? '+' : '−'}${nf(Math.abs(p), 1)} %` }; })) : '<p class="gl-sub">Pas d’exercice en commun avec avant : pas de progression à comparer.</p>', src: 'Séries notées · force estimée (Epley)' }));
  if (s.weight) out.push(card({ title: 'Poids', pill: plur(s.weight.n, 'pesée'), cls: 'w2', num: s.weight.delta == null ? up(s.weight.end.kg, 1) : `${s.weight.delta > 0 ? '+' : s.weight.delta < 0 ? '−' : ''}${up(Math.abs(s.weight.delta), 1)}`, unit: 'kg', sub: s.weight.delta == null ? `Une seule pesée, le ${day(s.weight.end.date)}` : `De ${nf(s.weight.start.kg, 1)} kg (${day(s.weight.start.date)}) à ${nf(s.weight.end.kg, 1)} kg (${day(s.weight.end.date)})`, body: lines([{ name: 'Poids', color: C[1], pts }], { fmt: v => nf(v, 1) + ' kg' }), src: 'Pesées' }));
  const he = [s.sleep && { t: 'Sommeil', s: noted(s.sleep, 'nuit'), v: hm(s.sleep.v * 60) }, s.nights && !s.sleep && { t: 'Sommeil', s: 'durée non notée', v: plur(s.nights, 'nuit') }, s.steps && { t: 'Pas par jour', s: noted(s.steps, 'jour'), v: nf(s.steps.v) }, s.hr && { t: 'Cœur au repos', s: noted(s.hr, 'jour'), v: nf(s.hr.v) + ' bpm' }, s.hrv && { t: 'HRV', s: noted(s.hrv, 'jour'), v: nf(s.hrv.v, 1) + ' ms' }].filter(Boolean);
  if (he.length) out.push(card({ title: 'Sommeil et santé', pill: 'moyennes', cls: 'w2', body: rows(he), src: 'Seulement les jours notés' }));
  if (s.kcal || s.prot) out.push(card({ title: 'Nutrition', pill: 'moyennes', cls: 'w2', body: rows([s.kcal && { t: 'Calories', s: noted(s.kcal, 'jour'), v: nf(s.kcal.v) + ' kcal' }, s.prot && { t: 'Protéines', s: noted(s.prot, 'jour'), v: nf(s.prot.v) + ' g' }].filter(Boolean)), src: 'Seulement les jours notés' }));
  if (s.habits.length) out.push(card({ title: 'Habitudes', pill: plur(s.tracked, 'jour') + (s.tracked > 1 ? ' suivis' : ' suivi'), cls: 'w2', body: `<div class="bl-hab">${s.habits.map(h => `<div class="gl-meter" data-tip="${esc(`${h.name} · ${h.done} fois sur ${plur(h.of, 'jour')}`)}"><span>${esc(h.name)}</span><div class="gl-bar"><i style="width:${h.rate * 100}%"></i></div><b>${nf(h.rate * 100)} %</b></div>`).join('')}</div>`, src: 'Un jour suivi = au moins une habitude notée' }));
  if (s.money) Object.entries(s.money).forEach(([cur, m]) => out.push(card({ title: 'Argent', pill: cur, cls: 'w2', num: `${m.in - m.out >= 0 ? '+' : '−'}${up(Math.abs(m.in - m.out), 2)}`, unit: cur, sub: `Reçu ${nf(m.in, 2)} · dépensé ${nf(m.out, 2)}`, body: rows(Object.entries(m.cats).sort((a, b) => b[1].out - a[1].out || b[1].in - a[1].in).map(([c, v]) => ({ t: CATS[c] || c, s: v.in && v.out ? `reçu ${nf(v.in, 2)}` : '', v: v.out ? nf(v.out, 2) : '+' + nf(v.in, 2) }))), src: 'Finances · montants dans leur devise' })));
  return out.join('');
}
function mois(d) {
  const ym = calMonth, name = `${LONG[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, s = periodStats(d, ...monthRange(ym)), pv = shiftMonth(ym, -1), ly = shiftMonth(ym, -12), short = k => `${MONTHS[+k.slice(5) - 1]} ${k.slice(2, 4)}`;
  const nav = card({ title: 'Mois', pill: s.open ? `en cours, au ${day(d.today)}` : s.future ? 'à venir' : 'complet', cls: 'w4', body: pager('cal', name, ym.slice(0, 4) > firstYear(d) || ym.slice(5) > '01', ym < `${d.year + 1}-12`) + compare([[short(ym), s], [short(pv), periodStats(d, ...monthRange(pv))], [short(ly), periodStats(d, ...monthRange(ly))]]), src: s.open ? 'Mois en cours comparé à des mois complets' : 'Comparé au mois d’avant et au même mois l’an dernier, s’ils ont des données' });
  if (s.empty) return { head: [`${name[0].toUpperCase()}${name.slice(1)} :`, s.future ? 'pas encore commencé.' : 'sans données.'], facts: s.future ? [] : ['rien d’enregistré, ce qui ne veut pas dire rien de fait'], html: nav };
  return { head: [s.n ? `${plur(s.n, 'séance')} en ${name},` : `Aucune séance notée en ${name},`, s.weight?.delta ? `${s.weight.delta > 0 ? '+' : '−'}${nf(Math.abs(s.weight.delta), 1)} kg.` : s.habitRate != null ? `${nf(s.habitRate * 100)} % des habitudes tenues.` : 'le reste est là.'], facts: [plur(s.sportDays, 'jour') + ' de sport', s.min ? hm(s.min) + ' saisies' : '', s.kcal ? `${nf(s.kcal.v)} kcal en moyenne` : ''].filter(Boolean), html: nav + periodCards(d, s) };
}
function annee(d) {
  const y = String(viewYear), l = d.sessions.filter(s => s.date.startsWith(y)), P = periodStats(d, y + '-01-01', y + '-12-31'), prevY = periodStats(d, `${y - 1}-01-01`, `${y - 1}-12-31`);
  const nav = card({ title: 'Année', pill: P.open ? 'en cours' : P.future ? 'à venir' : 'complète', cls: 'w4', body: pager('an', y, viewYear > firstYear(d), viewYear < d.year + 1) + monthTiles(d, y) + compare([[y, P], [String(y - 1), prevY]]), src: 'Touche un mois pour l’ouvrir' });
  if (P.empty) return { head: [`${y} :`, P.future ? 'pas encore commencée.' : 'sans données.'], facts: ['rien d’enregistré, ce qui ne veut pas dire rien de fait'], html: nav };
  if (!l.length) return { head: [`${y} :`, 'aucune séance notée.'], facts: [], html: nav + periodCards(d, P) };
  const by = group(l, s => s.date), end = P.end, start = TZ.mondayOf(y + '-01-01'), N = TZ.diffDays(start, end) + 1, S = 12.5;
  let marks = '', cells = '';
  for (let i = 0; i < N; i++) { const dt = TZ.addDays(start, i); if (!dt.startsWith(y)) continue; const a = by[dt], x = Math.floor(i / 7) * S * 1.12, yy = (i % 7) * S * 1.12 + 16, min = sum(a || [], s => s.min);
    if (dt.endsWith('-01')) marks += `<text x="${x}" y="9">${MONTHS[+dt.slice(5, 7) - 1]}</text>`;
    cells += `<rect data-tip="${esc(day(dt, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + (a ? a.map(s => SPORTS[s.sport]).join(' + ') + (min ? ' · ' + hm(min) : ' · durée non saisie') : 'pas de séance enregistrée'))}" x="${x}" y="${yy}" width="${S}" height="${S}" rx="3.500" fill="${a ? 'var(--c2)' : 'rgba(255,255,255,.10)'}" fill-opacity="${a ? (min ? Math.min(1, .35 + min / 120) : .35).toFixed(2) : 1}"/>`; }
  const W = Math.ceil(N / 7) * S * 1.12, days = Object.keys(by).sort();
  let best = 0, cur = 0, prev = null, bestEnd = null; days.forEach(x => { cur = prev && TZ.diffDays(prev, x) === 1 ? cur + 1 : 1; if (cur > best) { best = cur; bestEnd = x; } prev = x; });
  const wks = Object.entries(group(l, s => TZ.mondayOf(s.date))).sort((a, b) => sum(b[1], s => s.min) - sum(a[1], s => s.min) || b[1].length - a[1].length)[0];
  let gap = 0, gs = null; days.forEach((x, i) => { const g = i ? TZ.diffDays(days[i - 1], x) - 1 : 0; if (g > gap) { gap = g; gs = days[i - 1]; } });
  const mon = MONTHS.slice(0, +P.end.slice(5, 7)).map((n, i) => { const a = l.filter(s => +s.date.slice(5, 7) === i + 1); return { l: n.replace('.', ''), v: sum(a, s => s.min) / 60, t: a.length ? `${n} · ${hm(sum(a, s => s.min))} · ${plur(a.length, 'séance')}` : `${n} · sans séance notée`, seg: Object.keys(SPORTS).map(k => ({ v: sum(a.filter(s => s.sport === k), s => s.min) / 60, c: SPORT_COLOR[k] })) }; });
  const sp = Object.entries(group(l, s => s.sport)).map(([k, a]) => ({ l: SPORTS[k], v: a.length, s: String(a.length), t: `${SPORTS[k]} · ${plur(a.length, 'séance')} · ${hm(sum(a, s => s.min))} saisies` })).sort((a, b) => b.v - a.v);
  const far = l.filter(s => s.sport === 'course').sort((a, b) => b.km - a.km)[0], total = sum(l, s => s.min), blind = l.filter(s => s.min == null).length;
  const out = [nav, card({ title: `Tes jours en ${y}`, pill: plur(days.length, 'jour') + ' avec sport', cls: 'w4', body: `<div class="bl-heat"><svg viewBox="0 0 ${W} 116">${marks}${cells}</svg></div><p class="gl-sub">Plus la case est vive, plus la durée est longue. Une case grise veut dire « rien d’enregistré », pas forcément « repos ».</p>`, src: 'Toutes les séances' })];
  if (total) out.push(card({ title: 'Heures par mois', pill: y, cls: 'w2', num: hm(total), sub: blind ? `${plur(blind, 'séance')} sans durée, non comptée${blind > 1 ? 's' : ''}` : '', body: bars(mon) + legend(Object.entries(SPORTS).filter(([k]) => l.some(s => s.sport === k)).map(([k, x]) => ({ l: x, c: SPORT_COLOR[k] }))), src: 'Durées saisies' }));
  out.push(card({ title: 'Plus longue série', pill: bestEnd ? 'jusqu’au ' + day(bestEnd) : '', num: up(best), unit: best > 1 ? 'jours de suite' : 'jour', src: 'Toutes les séances' }));
  out.push(card({ title: 'Plus grosse semaine', pill: 'du ' + day(wks[0]), num: up(wks[1].length), unit: wks[1].length > 1 ? 'séances' : 'séance', sub: sum(wks[1], s => s.min) ? hm(sum(wks[1], s => s.min)) + ' saisies' : 'durées non saisies', src: 'Toutes les séances' }));
  if (gap > 6) out.push(card({ title: 'Plus long vide', pill: 'à vérifier', num: up(gap), unit: 'jours', sub: `Après le ${day(gs)}. Vraie pause ou séances non notées ?`, src: 'Toutes les séances' }));
  if (far) out.push(card({ title: 'Course la plus longue', pill: day(far.date), num: up(far.km, 1), unit: 'km', sub: `${far.min == null ? 'durée non saisie' : hm(far.min)}${far.odd ? ' · durée à vérifier' : ''}${far.pace ? ' · ' + pace(far.pace) + ' /km' : ''}`, src: 'Course' }));
  out.push(periodCards(d, P));
  return { head: [`${plur(days.length, 'jour')} de sport en ${y},`, `${best} d’affilée au mieux.`], facts: [plur(l.length, 'séance'), total ? hm(total) + ' saisies' : 'durées non saisies', far ? `${nf(sum(l.filter(s => s.sport === 'course'), s => s.km))} km courus` : plur(sp.length, 'sport')], html: out.join('') };
}

// ── Nutrition ────────────────────────────────────────────────────
function nutrition(d) {
  const w7 = TZ.lastNDays(7, d.today).slice().reverse(), by = group(d.meals, m => m.date), out = [];
  if (!d.meals.length && d.weights.length < 2) return empty('Aucun repas noté', 'Ajoute un repas dans Santé : calories, protéines et poids s’afficheront ici.', 'health.html', 'Ouvrir Santé');
  const T = isProfileComplete(d.nut) ? computeDailyTargets(d.nut, d.activityKcal) : null, tot = x => { const a = by[x] || []; return { k: sum(a, m => m.calories), p: sum(a, m => m.protein_g), c: sum(a, m => m.carbs_g), f: sum(a, m => m.fat_g), n: a.length }; };
  const t = tot(d.today), log = w7.filter(x => tot(x).n), avg = k => log.length ? sum(log, x => tot(x)[k]) / log.length : 0;
  if (t.n) { const R = [['Protéines', t.p, PROTEIN_FIXED_G, 52, C[1]], ['Glucides', t.c, T?.carbs_g, 41, C[0]], ['Lipides', t.f, T?.fat_g, 30, C[2]]];
    out.push(card({ title: 'Aujourd’hui', pill: T ? `cible ${nf(T.calories)} kcal` : 'profil à compléter', cls: 'w2', body: `<div class="bl-two"><svg viewBox="0 0 120 120" style="width:170px" role="img"><g transform="rotate(-90 60 60)">${R.map(([n, v, g, r, c]) => `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${c}" stroke-opacity=".2" stroke-width="8"/>${g ? `<circle data-tip="${n} · ${nf(v)} / ${nf(g)} g" cx="60" cy="60" r="${r}" fill="none" stroke="${c}" stroke-width="8" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.min(100, v / g * 100)} 100"/>` : ''}`).join('')}</g><text x="60" y="61" text-anchor="middle" style="font-size:17px;fill:var(--text-primary)">${nf(t.k)}</text><text x="60" y="74" text-anchor="middle">kcal</text></svg>${rows(R.map(([n, v, g]) => ({ t: n, v: `${nf(v)}${g ? ' / ' + nf(g) : ''} g` })))}</div>`, src: 'Repas · même cible que Santé' })); }
  if (log.length) { out.push(card({ title: 'Protéines par jour', pill: '7 jours', num: up(avg('p')), unit: 'g en moyenne', sub: `Sur ${plur(log.length, 'jour')} noté${log.length > 1 ? 's' : ''}`, body: bars(w7.map(x => ({ l: day(x, { weekday: 'narrow' }), v: tot(x).p, hot: tot(x).p >= PROTEIN_FIXED_G, t: `${day(x)} · ${tot(x).n ? nf(tot(x).p) + ' g' : 'rien de noté'}` })), { goal: PROTEIN_FIXED_G, w: SMALL() }), src: `Repas · ligne à ${PROTEIN_FIXED_G} g` }));
    out.push(card({ title: 'Calories par jour', pill: '7 jours', num: up(avg('k')), unit: 'kcal en moyenne', sub: `Sur ${plur(log.length, 'jour')} noté${log.length > 1 ? 's' : ''}`, body: bars(w7.map(x => ({ l: day(x, { weekday: 'narrow' }), v: tot(x).k, t: `${day(x)} · ${tot(x).n ? nf(tot(x).k) + ' kcal' : 'rien de noté'}` })), { goal: T?.calories, w: SMALL() }), src: T ? 'Repas · ligne = cible' : 'Repas' })); }
  if (d.weights.length > 1) { const goal = Number(d.nut?.goal_weight_kg) || 90, w = d.weights.slice(-60), p = projectGoalDate(d.weights, goal, d.today);
    out.push(card({ title: 'Poids', pill: `objectif ${nf(goal)} kg`, cls: 'w2', num: up(w.at(-1).kg, 1), unit: 'kg', sub: p.status === 'ok' ? `À ce rythme, objectif atteint vers le ${day(p.date, { day: 'numeric', month: 'long', year: 'numeric' })}` : p.status === 'reached' ? 'Objectif atteint' : p.status === 'not_losing' ? 'Le poids ne baisse pas en ce moment' : 'Pas assez de pesées pour projeter', body: lines([{ name: 'Poids', color: C[1], pts: w.map(x => ({ d: x.date, v: x.kg })) }], { fmt: v => nf(v, 1) + ' kg' }), src: 'Pesées' })); }
  if (t.n) out.push(card({ title: 'Journal du jour', pill: plur(t.n, 'aliment'), cls: 'w2', body: rows((by[d.today] || []).slice(-7).map(m => ({ t: m.custom_name || 'Aliment', s: { breakfast: 'Déjeuner', lunch: 'Dîner', dinner: 'Souper', snacks: 'Collation', snack: 'Collation' }[m.meal_type] || '', v: `${nf(m.calories)} kcal` }))), src: 'Repas' }));
  const wa = d.water.filter(x => x.date >= w7[0]); if (wa.length) out.push(card({ title: 'Eau', pill: '7 jours', num: up(sum(wa, x => x.count) / wa.length, 1), unit: 'par jour noté', body: bars(w7.map(x => { const v = wa.find(q => q.date === x)?.count || 0; return { l: day(x, { weekday: 'narrow' }), v, t: `${day(x)} · ${v}` }; }), { w: SMALL() }), src: 'Eau' }));
  return { head: log.length ? [`${nf(avg('p'))} g de protéines par jour,`, avg('p') >= PROTEIN_FIXED_G ? 'objectif tenu.' : `${nf(PROTEIN_FIXED_G - avg('p'))} g manquent.`] : ['Aucun repas noté', 'depuis 7 jours.'], facts: [`${log.length} jours notés sur 7`, `${nf(avg('k'))} kcal en moyenne`, d.weights.length ? `${nf(d.weights.at(-1).kg, 1)} kg` : 'aucune pesée'], html: out.join('') };
}

const CATS = { salary:'Salaire', scholarship:'Bourse', freelance:'Freelance', dividends:'Dividendes', other_income:'Autres revenus', housing:'Logement', transport:'Transport', food:'Alimentation', leisure:'Loisirs', education:'Éducation', health:'Santé', subscriptions:'Abonnements', other_expense:'Autres dépenses' };
// ── Argent ───────────────────────────────────────────────────────
function argent(d) {
  const { cur, rate } = d.money, M = (v, dec = 0) => `${nf(v * rate, dec)} ${cur}`, out = [], byCat = group(d.assets, a => a.category), CAT = { bank: 'Banque', stocks: 'Actions', crypto: 'Crypto', other: 'Autre' };
  const net = sum(d.assets, a => a.amount), alloc = Object.entries(byCat).map(([k, a], i) => ({ k, v: sum(a, x => x.amount) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  const month = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 }, subM = sum(d.subs, s => s.amount * (month[s.period] || 1));
  const ms = Object.values(d.cash.reduce((o, e) => { const k = `${e.year}-${String(e.month).padStart(2, '0')}`; const x = o[k] ||= { k, inc: 0, exp: 0, cat: {} }; if (e.direction === 'income') x.inc += +e.amount; else { x.exp += +e.amount; x.cat[e.category] = (x.cat[e.category] || 0) + +e.amount; } return o; }, {})).sort((a, b) => a.k < b.k ? -1 : 1).slice(-8), lm = ms.at(-1);
  if (!d.assets.length && !d.subs.length && !ms.length && d.history.length < 2) return empty('Aucune donnée d’argent', 'Ajoute un compte ou une dépense dans Finances : ce bilan se remplira.', 'finance.html', 'Ouvrir Finances');
  const mLab = k => `${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}`, h = d.history.slice(-120), diff = h.length > 1 ? h.at(-1).total - h[0].total : null;
  if (d.assets.length) out.push(card({ title: 'Valeur nette', pill: diff == null ? cur : `${diff >= 0 ? '+' : '−'}${M(Math.abs(diff))} depuis ${day(h[0].date)}`, cls: 'w2', num: up(net * rate), unit: cur, body: lines([{ name: 'Valeur nette', color: C[1], pts: h.map(x => ({ d: x.date, v: x.total })) }], { fmt: v => M(v) }), src: 'Finances · comptes saisis' }));
  if (alloc.length) out.push(card({ title: 'Répartition', pill: plur(d.assets.length, 'compte'), body: `<div style="display:flex;justify-content:center">${donut(alloc.map((a, i) => ({ v: a.v, c: C[i % 4], t: `${CAT[a.k]} · ${M(a.v)} · ${nf(a.v / net * 100)} %` })), nf(alloc[0].v / net * 100) + ' %')}</div>${legend(alloc.map((a, i) => ({ l: `${CAT[a.k]} ${nf(a.v / net * 100)} %`, c: C[i % 4] })))}`, src: 'Finances' }));
  if (d.subs.length) { const nx = d.subs.filter(s => s.renewal && s.renewal >= d.today).sort((a, b) => a.renewal < b.renewal ? -1 : 1).slice(0, 4); out.push(card({ title: 'Abonnements', pill: plur(d.subs.length, 'actif'), num: up(subM * rate), unit: cur + ' par mois', sub: `${M(subM * 12)} par an`, body: nx.length ? rows(nx.map(s => ({ t: s.name, s: 'le ' + day(s.renewal), v: s.entered_amount != null ? `${nf(s.entered_amount, s.entered_amount % 1 ? 2 : 0)} ${s.entered_currency || ''}` : M(s.amount) }))) : '', src: 'Finances' })); }
  if (ms.length) { out.push(card({ title: 'Entrées et sorties', pill: mLab(lm.k), cls: 'w2', num: `${lm.inc - lm.exp >= 0 ? '+' : '−'}${up(Math.abs(lm.inc - lm.exp) * rate)}`, unit: cur, sub: lm.inc ? `Taux d’épargne : ${nf((lm.inc - lm.exp) / lm.inc * 100)} %` : 'Aucun revenu saisi ce mois-là', body: bars(ms.flatMap(x => [{ l: MONTHS[+x.k.slice(5) - 1].replace('.', ''), v: x.inc, seg: [{ v: x.inc, c: C[1] }], t: `${mLab(x.k)} · entrées ${M(x.inc)}` }, { l: '', v: x.exp, seg: [{ v: x.exp, c: C[0] }], t: `${mLab(x.k)} · sorties ${M(x.exp)}` }])) + legend([{ l: 'Entrées', c: C[1] }, { l: 'Sorties', c: C[0] }]), src: 'Flux de trésorerie' }));
    const cats = Object.entries(lm.cat).sort((a, b) => b[1] - a[1]).slice(0, 6); if (cats.length) out.push(card({ title: 'Où part l’argent', pill: mLab(lm.k), cls: 'w2', body: meters(cats.map(([c, v]) => ({ l: CATS[c] || c, v, s: M(v), t: `${CATS[c] || c} · ${M(v)} · ${nf(v / lm.exp * 100)} % des sorties` }))), src: 'Flux de trésorerie' })); }
  const ord = d.orders.filter(o => !o.deducted_at); if (ord.length) out.push(card({ title: 'Commandes en attente', pill: String(ord.length), num: up(sum(ord, o => o.amount) * rate), unit: cur, body: rows(ord.slice(0, 4).map(o => ({ t: o.name, v: M(o.amount) }))), src: 'Finances' }));
  if (d.wishes.length) out.push(card({ title: 'Envies', pill: String(d.wishes.length), num: up(sum(d.wishes, o => o.amount) * rate), unit: cur, body: rows(d.wishes.slice(0, 4).map(o => ({ t: o.name, v: M(o.amount || 0) }))), src: 'Finances' }));
  return { head: d.assets.length ? [`${M(net)} de côté,`, d.subs.length ? `${M(subM)} d’abonnements par mois.` : 'aucun abonnement saisi.'] : ['Aucun compte saisi,', 'le reste est là.'], facts: [d.money.wanted ? `taux ${d.money.wanted} indisponible, affiché en CHF` : `en ${cur}`, plur(d.assets.length, 'compte'), lm ? `dernier mois saisi : ${mLab(lm.k)}` : 'aucun flux saisi'], html: out.join('') };
}

// ── Objectifs ────────────────────────────────────────────────────
function nodes(d) {
  return [...d.yearly.filter(o => o.status !== 'Abandoned').map(o => ({ k: 'Objectif', t: o.title, c: 1 })), ...d.monthly.filter(o => o.status === 'Active').map(o => ({ k: 'Objectif du mois', t: o.title, c: 1 })), ...d.habits.filter(h => h.active).map(h => ({ k: 'Habitude', t: h.name, c: 0 })),
    ...d.books.filter(b => b.status !== 'abandoned').slice(-14).map(b => ({ k: 'Livre', t: b.title, c: 2 })), ...d.notes.slice(-10).map(n => ({ k: 'Note du ' + day(n.date), t: n.note, c: 3 }))].slice(0, 60);
}
function objectifs(d) {
  const N = nodes(d), out = [], yr = d.yearly.filter(o => o.year >= d.year && o.status !== 'Abandoned'), ym = d.today.slice(0, 7), mo = d.monthly.filter(o => `${o.year}-${String(o.month).padStart(2, '0')}` === ym && o.status !== 'Abandoned');
  const V = d.vision?.data || {}, plein = CHAMPS.some(([k]) => V[k]), court = (k, l) => V[k] ? `<div class="vs-b"><small>${l}</small><p>${esc(V[k])}</p></div>` : '';
  out.push(card({ title: 'Ma vision', pill: plein ? (d.vision.local ? 'sur cet appareil' : 'synchronisée') : 'à écrire', cls: 'w4', body: `${plein ? `${V.identite ? `<p class="vs-i">${esc(V.identite)}</p>` : ''}<div class="vs-g">${court('vision', 'Ce que je construis')}${court('non', 'Ce à quoi je dis non')}${court('piege', 'Le piège à surveiller')}</div>${V.anti ? `<details class="vs-a"><summary>Mon anti-vision</summary><p>${esc(V.anti)}</p></details>` : ''}` : '<p class="gl-sub">Écris où tu vas et ce que tu refuses de devenir. Tes objectifs prennent alors leur sens.</p>'}
    <div class="bl-switch vs-act"><button type="button" data-vision="edit">${plein ? 'Modifier' : 'Écrire ma vision'}</button><label tabindex="0" role="button">Importer un fichier<input type="file" id="vsFile" accept=".json,application/json" hidden></label></div>`, src: 'Privé · visible seulement dans ton compte' }));
  const obj = o => ({ t: o.title, s: [o.year > d.year ? String(o.year) : '', o.target_date ? 'pour le ' + day(o.target_date, { day: 'numeric', month: 'short', year: 'numeric' }) : 'sans date', o.category].filter(Boolean).join(' · '), v: o.status === 'Completed' ? 'Atteint' : o.progress_mode === 'manual' ? `${o.manual_progress || 0} %` : '' });
  if (N.length) out.push(card({ title: 'Ta constellation', pill: plur(N.length, 'élément'), cls: 'w2 h2', body: `<canvas class="bl-cloud" id="blCloud" role="img" aria-label="Objectifs, habitudes, livres et notes reliés entre eux"></canvas>${legend([{ l: 'Habitudes', c: C[0] }, { l: 'Objectifs', c: C[1] }, { l: 'Livres', c: C[2] }, { l: 'Notes', c: C[3] }])}`, src: 'Routine et Lecture' }));
  if (yr.length) out.push(card({ title: 'Objectifs', pill: `${yr.filter(o => o.status === 'Completed').length} / ${yr.length} atteints`, cls: 'w2', body: rows(yr.map(obj)), src: 'Routine · Année' }));
  if (mo.length) out.push(card({ title: 'Objectifs du mois', pill: `${mo.filter(o => o.status === 'Completed').length} / ${mo.length} atteints`, cls: 'w2', body: rows(mo.map(obj)), src: 'Routine · Mois' }));
  const on = d.habits.filter(h => h.active), days = TZ.lastNDays(28, d.today); if (on.length && d.habitLogs.length) { const done = new Set(d.habitLogs.filter(l => l.completed).map(l => l.habit_id + l.date)); out.push(card({ title: 'Habitudes tenues', pill: '28 jours', cls: 'w2', body: meters(on.map(h => { const v = days.filter(x => done.has(h.id + x)).length; return { l: h.name, v: v || .01, s: `${v}/28`, t: `${h.name} · ${v} jours sur 28` }; })), src: 'Routine' })); }
  if (d.focus.length) { const w = mondays(8, d.today).map(m => ({ m, v: sum(d.focus.filter(f => inWeek(TZ.dateStr(new Date(f.started_at)), m)), f => f.seconds) / 3600 })); out.push(card({ title: 'Travail concentré', pill: '8 semaines', cls: 'w2', num: hm(w.at(-1).v * 60), unit: 'cette semaine', body: bars(w.map((x, i) => ({ l: day(x.m, { day: 'numeric' }), v: x.v, hot: i === 7, t: `Semaine du ${day(x.m)} · ${hm(x.v * 60)}` }))), src: 'Focus50' })); }
  const read = d.books.filter(b => b.status === 'completed' && b.finished_at?.startsWith(String(d.year))); if (d.books.length) out.push(card({ title: 'Livres terminés', pill: String(d.year), num: up(read.length), unit: `${d.books.filter(b => b.status === 'reading').length} en cours`, body: read.length ? rows(read.slice(-3).map(b => ({ t: b.title, s: b.author || '' }))) : '', src: 'Lecture' }));
  const undated = yr.filter(o => !o.target_date && o.status === 'Active').length;
  return { head: !N.length ? ['Où veux-tu aller ?', 'Commence par ta vision.'] : yr.length ? [`${plur(yr.length, 'objectif')} pour l’année,`, undated ? `${undated} sans date.` : 'tous datés.'] : ['Tes habitudes tournent,', 'il manque un objectif daté.'], facts: [plur(on.length, 'habitude') + (on.length > 1 ? ' actives' : ' active'), plur(mo.length, 'objectif') + ' ce mois-ci', plur(read.length, 'livre') + (read.length > 1 ? ' terminés' : ' terminé')], html: out.join(''), after: () => { if (N.length) cloud($('blCloud'), N); } };
}
let stopCloud = null;
function cloud(cv, N) {
  const ctx = cv.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches, css = getComputedStyle(document.documentElement), col = [1, 2, 3, 4].map(i => css.getPropertyValue('--c' + i).trim());
  const P = N.map((n, i) => { const y = N.length > 1 ? 1 - i / (N.length - 1) * 2 : 0, r = Math.sqrt(1 - y * y), a = i * 2.39996; return { ...n, x: Math.cos(a) * r, y, z: Math.sin(a) * r }; });
  let rot = 0, raf = 0, hold = false, scr = [];
  function draw() {
    const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); if (!W) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = W * dpr; cv.height = H * dpr; } ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const R = Math.min(W, H) * .43, s = Math.sin(rot), c = Math.cos(rot); scr = P.map(p => { const x = p.x * c - p.z * s, z = p.x * s + p.z * c, k = 1 / (1.9 - z * .6) * 1.7; return { p, z, X: W / 2 + x * R * k, Y: H / 2 + p.y * R * k, k }; });
    ctx.lineWidth = .7; for (let i = 0; i < scr.length; i++) for (let j = i + 1; j < scr.length; j++) { const dd = Math.hypot(scr[i].p.x - scr[j].p.x, scr[i].p.y - scr[j].p.y, scr[i].p.z - scr[j].p.z); if (dd < (N.length < 12 ? 1.3 : .75)) { ctx.globalAlpha = .1 + .14 * (scr[i].z + scr[j].z + 2) / 4; ctx.strokeStyle = col[0]; ctx.beginPath(); ctx.moveTo(scr[i].X, scr[i].Y); ctx.lineTo(scr[j].X, scr[j].Y); ctx.stroke(); } }
    [...scr].sort((a, b) => a.z - b.z).forEach(q => { ctx.globalAlpha = .45 + .55 * (q.z + 1) / 2; ctx.fillStyle = col[q.p.c]; ctx.beginPath(); ctx.arc(q.X, q.Y, (q.p.c === 1 ? 6.5 : 4.5) * q.k, 0, 7); ctx.fill(); }); ctx.globalAlpha = 1;
  }
  const loop = () => { if (!hold && !document.hidden) { rot += .0028; draw(); } raf = requestAnimationFrame(loop); };
  const pick = e => { const b = cv.getBoundingClientRect(), n = scr.map(q => ({ q, d: Math.hypot(q.X - (e.clientX - b.left), q.Y - (e.clientY - b.top)) })).sort((a, z) => a.d - z.d)[0]; hold = !!n && n.d < 26; if (hold) cv.dataset.tip = `${n.q.p.k} · ${n.q.p.t.slice(0, 60)}`; else delete cv.dataset.tip; };
  cv.addEventListener('pointermove', pick, true); cv.addEventListener('pointerdown', pick, true); cv.addEventListener('pointerleave', () => { hold = false; delete cv.dataset.tip; });
  draw(); if (!still) loop(); stopCloud = () => cancelAnimationFrame(raf);
}

// ── Données ──────────────────────────────────────────────────────
function donnees(d) {
  const D90 = TZ.addDays(d.today, -89), S = [['Muscu', d.sessions.filter(s => s.sport === 'muscu').map(s => s.date), 'force et volume'], ['Course', d.runs.map(r => r.started_at), 'distance et allure'], ['Natation', d.swims.map(r => r.date), 'distance et allure'], ['Stretching', d.stretch.map(r => r.date), 'souplesse'], ['Poids', d.weights.map(r => r.date), 'cible calorique'], ['Nutrition', d.nutDays.map(r => r.date), 'calories et protéines'], ['Sommeil', d.sleep.map(r => r.date), 'heures dormies'], ['Pas', d.health.filter(r => r.steps != null).map(r => r.date), 'activité du jour'], ['Cœur au repos', d.health.filter(r => r.resting_hr != null).map(r => r.date), 'forme et récupération'], ['HRV', d.health.filter(r => r.hrv != null).map(r => r.date), 'récupération'], ['Habitudes', d.habitLogs.filter(l => l.completed).map(r => r.date), 'routine'], ['Eau', d.water.map(r => r.date), 'hydratation'], ['Focus50', d.focus.map(r => TZ.dateStr(new Date(r.started_at))), 'travail concentré'], ['Finances', d.history.map(r => r.date), 'valeur nette']]
    .map(([n, a, use]) => { const u = [...new Set(a)].sort(); return { n, use, last: u.at(-1), n90: u.filter(x => x >= D90).length, u: new Set(u) }; });
  const live = S.filter(s => s.last), off = S.filter(s => !s.last), wk = mondays(13, d.today);
  const out = live.map(s => { const ago = TZ.diffDays(s.last, d.today); return card({ title: s.n, pill: ago <= 0 ? 'à jour' : ago === 1 ? 'hier' : `il y a ${ago} jours`, num: up(s.n90), unit: 'jours sur 90', body: bars(wk.map(m => { const v = Array.from({ length: 7 }, (_, i) => TZ.addDays(m, i)).filter(x => s.u.has(x)).length; return { l: '', v, t: `Semaine du ${day(m)} · ${v} jour${v > 1 ? 's' : ''}` }; }), { h: 74, w: SMALL() }), src: `Dernière entrée ${day(s.last)} · sert à : ${s.use}` }); });
  out.push(card({ title: 'Sans données', pill: 'rien d’enregistré', cls: 'w2', body: rows([{ t: 'Rendez-vous et cours', s: 'pas encore dans All In' }, ...off.map(s => ({ t: s.n, s: 'rien d’enregistré' }))]), src: 'Saisie ou import' }));
  const errs = Object.keys(d.missing); if (errs.length) out.push(card({ title: 'Non chargé', pill: String(errs.length), cls: 'w2', body: rows(errs.map(k => ({ t: k, s: 'la table n’a pas répondu ou n’existe pas encore' }))), src: 'Supabase' }));
  const best = [...live].sort((a, b) => b.n90 - a.n90)[0];
  return { head: live.length ? [`${best.n.split(' (')[0]} : ta source la plus suivie,`, `${best.n90} jours sur 90.`] : ['Aucune donnée', 'pour le moment.'], facts: [plur(live.length, 'source') + (live.length > 1 ? ' actives' : ' active'), plur(off.length, 'source') + (off.length > 1 ? ' vides' : ' vide')], html: out.join('') };
}

// ── Navigation entre écrans ──────────────────────────────────────
const SCREENS = [['force', 'Force', force], ['seances', 'Séances', seances], ['calendrier', 'Calendrier', calendrier], ['mois', 'Mois', mois], ['annee', 'Année', annee], ['nutrition', 'Nutrition', nutrition], ['argent', 'Argent', argent], ['objectifs', 'Objectifs', objectifs], ['donnees', 'Données', donnees]];
const KEY = 'bilan:active_tab';
let data = null, active = SCREENS.some(s => s[0] === location.hash.slice(1)) ? location.hash.slice(1) : localStorage.getItem(KEY) || 'force';
if (!SCREENS.some(s => s[0] === active)) active = 'force';
$('blTabs').innerHTML = SCREENS.map(([k, l]) => `<button type="button" role="tab" data-k="${k}">${l}</button>`).join('');

function render() {
  const [, , fn] = SCREENS.find(s => s[0] === active);
  document.querySelectorAll('#blTabs button').forEach(b => { const on = b.dataset.k === active; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); if (on) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  if (!data) return;
  stopCloud?.(); stopCloud = null;
  let r; try { r = fn(data); } catch (e) { console.error('Bilan ' + active, e); r = empty('Cet écran n’a pas pu s’afficher', 'Recharge la page. Si ça continue, dis-le-moi avec le nom de l’écran.'); }
  $('blHead').innerHTML = `<div class="bl-date">${day(data.today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div><h2>${esc(r.head[0])} <span>${esc(r.head[1])}</span></h2><p class="bl-facts">${r.facts.map(esc).join('<i>/</i>')}</p>${['seances', 'calendrier', 'mois'].includes(active) ? `<div class="bl-act"><button type="button" class="bl-add" data-jour="${addDay()}">Ajouter</button></div>` : active === 'donnees' ? '<div class="bl-act"><button type="button" class="bl-add" data-import>Importer des CSV</button></div>' : ''}`;
  const g = $('blGrid'); g.innerHTML = r.html;
  g.querySelectorAll('.gl-card').forEach((c, i) => { c.style.animationDelay = Math.min(i * 45, 400) + 'ms'; });
  g.querySelectorAll('[data-up]').forEach(e => { const dec = +e.dataset.dec; countUp(e, +e.dataset.up, v => nf(v, dec)); });
  const heat = g.querySelector('.bl-heat'); if (heat) heat.scrollLeft = heat.scrollWidth;
  r.after?.();
}
$('blTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; window.haptic?.('light'); show(b.dataset.k); });
/** Jour proposé : aujourd'hui, ou le dernier jour du mois affiché s'il est passé. */
const addDay = () => { const t = data.today; return active === 'seances' || calMonth >= t.slice(0, 7) ? t : monthRange(calMonth)[1]; };
const openDay = e => { const j = e.target.closest('[data-jour]'); if (!j) return false; window.haptic?.('light'); ouvrirJour(j.dataset.jour, relire); return true; };
document.querySelector('main').addEventListener('click', async e => { if (e.target.closest('[data-import]')) (await import('../import-ui.js')).ouvrirImport(() => relire()); else openDay(e); });
document.querySelector('main').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-jour]:not(button)')) { e.preventDefault(); openDay(e); } });
function show(k) { active = k; localStorage.setItem(KEY, k); history.replaceState(null, '', '#' + k); render(); scrollTo({ top: 0 }); }
$('blGrid').addEventListener('click', e => {
  if (e.target.closest('[data-vision]')) { modifierVision(data.vision?.data || {}, relire); return; }
  const c = e.target.closest('[data-cal]'), r = e.target.closest('[data-run]');
  if (c) { const n = shiftMonth(calMonth, +c.dataset.cal); calMonth = n; viewYear = +n.slice(0, 4); render(); }
  const an = e.target.closest('[data-an]'), mo = e.target.closest('[data-mois]');
  if (an) { viewYear += +an.dataset.an; calMonth = viewYear + calMonth.slice(4); render(); }
  if (mo) { calMonth = mo.dataset.mois; viewYear = +calMonth.slice(0, 4); show('mois'); }
  if (r) { runPick = +r.dataset.run; render(); }
});
// Vision : après un enregistrement, on relit la base plutôt que de deviner
async function relire() { const m = data.money; data = { ...await loadBilan(), money: m }; render(); }
$('blGrid').addEventListener('change', e => { if (e.target.id !== 'vsFile' || !e.target.files[0]) return; importerVision(e.target.files[0], { existants: data.yearly.map(o => o.title), annee: +TZ.addDays(data.today, 30).slice(0, 4), onDone: relire }); e.target.value = ''; });
// Carte qui se soulève et s'incline légèrement vers la souris
if (matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
  $('blGrid').addEventListener('pointermove', e => { const c = e.target.closest('.gl-card'); if (!c) return; const b = c.getBoundingClientRect(), x = (e.clientX - b.left) / b.width - .5, y = (e.clientY - b.top) / b.height - .5; c.style.transform = `perspective(900px) translateY(-4px) rotateX(${(-y * 1.6).toFixed(2)}deg) rotateY(${(x * 1.6).toFixed(2)}deg)`; });
  $('blGrid').addEventListener('pointerout', e => { const c = e.target.closest('.gl-card'); if (c && !c.contains(e.relatedTarget)) c.style.transform = ''; });
}
render();
const [d, money] = await Promise.all([loadBilan(), loadCurrency()]);
data = { ...d, money };
render();
