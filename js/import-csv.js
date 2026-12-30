// ── Import CSV : lecture, détection du type, comparaison avec la base ──
// Rien n'est écrit ici avant executer(). Règles : une valeur existante n'est jamais
// remplacée sans ton choix, une case vide reste vide, rien n'est corrigé ni estimé.
import { supabase } from './supabase.js';
import * as TZ from './tz.js';
import * as S from './saisie-data.js';
import { findOrCreateExerciseId } from './workouts-data.js';
import { syncProfileWeight, mealDayTotals } from './nutrition-data.js';
import { CATEGORIES, REVENUS } from './releve-pdf.js';

export const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const nf = (v, d = 2) => Number(v).toLocaleString('fr-CA', { maximumFractionDigits: d });

// ── 1. Lecture ─────────────────────────────────────────────────
export function lireCsv(txt) {
  txt = txt.replace(/^\ufeff/, '');
  const tete = txt.slice(0, txt.search(/\r?\n|$/)), sep = ['\t', ';', ','].map(c => [c, tete.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = []; let cell = '', row = [], q = false, n = 1, debut = 1;
  const fin = () => { row.push(cell); cell = ''; if (row.some(c => c.trim())) lignes.push({ n: debut, c: row.map(x => x.trim()) }); row = []; };
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i]; if (ch === '\n') n++;
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { fin(); debut = n; } else if (ch !== '\r') cell += ch;
  }
  fin(); return lignes;
}
const ALIAS = {
  date: ['date', 'date_du_reveil', 'jour'], exercice: ['exercice', 'exercise'], serie: ['serie', 'set'], kg: ['kg', 'poids', 'poids_kg', 'charge', 'charge_kg'], reps: ['repetitions', 'reps', 'rep'], source: ['source'],
  type: ['type', 'sport'], min: ['duree_min', 'duree_en_min', 'duree', 'minutes'], km: ['distance_km', 'distance_en_km', 'distance'], coucher: ['coucher'], lever: ['lever'], heures: ['heures', 'heures_dormies'],
  fc: ['fc_repos', 'frequence_cardiaque_au_repos', 'fc'], hrv: ['hrv', 'vfc'], pas: ['pas'], k: ['calories', 'kcal'], p: ['proteines_g', 'proteines_en_g', 'proteines'], habitude: ['habitude'], faite: ['faite', 'fait'],
  mois: ['mois'], categorie: ['categorie'], depense: ['depense', 'total_depense'], recu: ['recu', 'total_recu'], devise: ['devise'], objectif: ['objectif'], vise: ['chiffre_vise'], pour: ['date_visee'], resultat: ['resultat'],
};
export const NOMS = { muscu: 'Muscu', seances: 'Séances', sommeil: 'Sommeil', sante: 'Santé', poids: 'Poids', nutrition: 'Nutrition', habitudes: 'Habitudes', argent: 'Argent', objectifs: 'Objectifs' };
export function detecter(h) {
  const a = k => h.includes(k);
  return a('exercice') && a('reps') ? 'muscu' : a('habitude') && a('faite') ? 'habitudes' : a('mois') && a('categorie') && (a('depense') || a('recu')) ? 'argent' : a('objectif') ? 'objectifs'
    : !a('date') ? null : a('type') && (a('min') || a('km')) ? 'seances' : a('coucher') || a('heures') ? 'sommeil' : a('pas') || a('fc') || a('hrv') ? 'sante' : a('k') || a('p') ? 'nutrition' : a('kg') ? 'poids' : null;
}
/** texte → { type, lignes: [{ n, date, … }], erreurs: [{ n, msg }] } */
export function analyser(txt) {
  const L = lireCsv(txt); if (!L.length) return { type: null, vide: true };
  const h = L[0].c.map(c => { const x = norm(c); return Object.keys(ALIAS).find(k => ALIAS[k].includes(x)) || x; }), type = detecter(h);
  return { type, colonnes: L[0].c, lignes: L.slice(1).map(l => l.c.slice(h.length).some(Boolean) ? { n: l.n, trop: true } : { n: l.n, ...Object.fromEntries(h.map((k, i) => [k, l.c[i] ?? ''])) }) };
}

// ── 2. Valeurs ─────────────────────────────────────────────────
class Refus extends Error {}
const nb = (v, quoi) => { const t = String(v ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'); if (t === '') return null; if (!/^-?\d+(\.\d+)?$/.test(t)) throw new Refus(`${quoi} « ${v} » n’est pas un nombre`); return Number(t); };
const jour = v => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || TZ.addDays(v, 0) !== v) throw new Refus(v ? `date « ${v} » illisible (attendu : AAAA-MM-JJ)` : 'date manquante'); if (v > TZ.todayStr()) throw new Refus(`date ${v} dans le futur`); return v; };
const heure = v => { if (!v) return null; const m = /^(\d{1,2})[:h](\d{2})(?::\d{2})?$/.exec(v); if (!m || +m[1] > 23 || +m[2] > 59) throw new Refus(`heure « ${v} » illisible`); return `${m[1].padStart(2, '0')}:${m[2]}`; };
const proche = (a, b, tol = 1e-6) => a != null && b != null && Math.abs(a - b) <= tol;

const PAGE = 1000;
async function tout(table, build = q => q) {
  const out = [];
  for (let i = 0; ; i += PAGE) { const { data, error } = await build(supabase.from(table).select('*')).range(i, i + PAGE - 1); if (error) throw error; out.push(...data); if (data.length < PAGE) return out; }
}
const entre = (col, ds) => q => q.gte(col, ds.reduce((a, b) => a < b ? a : b)).lte(col, ds.reduce((a, b) => a > b ? a : b)).order(col);

// ── 3. Comparaison ─────────────────────────────────────────────
// Élément : { ns, titre, etat: 'neuf' | 'complete' | 'pareil' | 'conflit' | 'ignore' | 'erreur', avant, apres, alerte, raison, options, choix, … }
const G = ['garder', 'Garder ce qui est dans All In'], R = ['remplacer', 'Remplacer par le fichier'], P = ['ajouter', 'Ajouter en plus'];

/** Une ligne par jour : on compare case par case. cols = { clé: [colonne, libellé, tolérance] } */
function comparerJour(x, vals, old, cols, montre) {
  const diff = [], ajoute = [], garde = {}, rempl = {};
  for (const [c, , tol] of cols) { const v = vals[c], o = old ? old[c] : null; garde[c] = o ?? v; rempl[c] = v ?? o; if (v == null) continue; if (o == null) ajoute.push(c); else if (!(typeof v === 'number' ? proche(Number(o), v, tol ?? 1e-6) : String(o).slice(0, String(v).length) === String(v))) diff.push(c); }
  const base = { ...x, avant: old ? montre(old) : '', apres: montre(vals) };
  if (!old) return { ...base, etat: 'neuf', ligne: { ...rempl, source: vals.source } };
  if (diff.length) return { ...base, etat: 'conflit', options: [G, R], ligneSi: { garder: ajoute.length ? { ...garde, source: old.source ?? null } : null, remplacer: { ...rempl, source: vals.source } } };
  return ajoute.length ? { ...base, etat: 'complete', ligne: { ...garde, source: old.source || vals.source } } : { ...base, etat: 'pareil' };
}
const parJour = (table, cols, lire, montre, extra) => async L => {
  const ok = L.filter(x => x.date), ds = ok.map(x => x.date), base = ds.length ? await tout(table, entre('date', ds)) : [], old = Object.fromEntries(base.map(r => [r.date, r])), vus = {}, plus = extra ? await extra.charger(ds) : null;
  return { table, conflit: 'user_id,date', items: L.map(x => {
    try {
      const date = jour(x.date), vals = lire(x), it = { ns: [x.n], titre: date, date };
      if (cols.every(([c]) => vals[c] == null)) throw new Refus('aucune valeur sur la ligne');
      const cle = JSON.stringify(cols.map(([c]) => vals[c])); if (vus[date]) return { ...it, etat: 'ignore', apres: montre(vals), raison: vus[date] === cle ? 'ligne en double dans le fichier' : 'deuxième valeur pour ce jour dans le fichier, la première est gardée' }; vus[date] = cle;
      const passe = extra?.avant(plus, date, vals); if (passe) return { ...it, apres: montre(vals), ...passe };
      return { ...comparerJour(it, vals, old[date], cols, montre), alerte: vals.alerte };
    } catch (e) { return refus(e, x); }
  }) };
};
const refus = (e, x) => { if (!(e instanceof Refus)) throw e; return { ns: [x.n], titre: x.date || x.mois || x.objectif || '', etat: 'erreur', raison: e.message }; };
const hors = (v, a, b, t) => v != null && (v < a || v > b) ? t : null;

const PLANS = {
  sommeil: parJour('sleep_logs', [['bed_time'], ['wake_time'], ['hours', '', .001]], x => { const hours = nb(x.heures, 'heures'); return { bed_time: heure(x.coucher), wake_time: heure(x.lever), hours, source: x.source || 'Import', alerte: hors(hours, 2, 14, `${nf(hours ?? 0)} h de sommeil`) }; }, v => [v.hours != null && nf(v.hours) + ' h', v.bed_time && String(v.bed_time).slice(0, 5), v.wake_time && '→ ' + String(v.wake_time).slice(0, 5)].filter(Boolean).join(' ')),
  sante: parJour('daily_health', [['steps'], ['resting_hr', '', .001], ['hrv', '', .001]], x => { const steps = nb(x.pas, 'pas'), hr = nb(x.fc, 'fréquence'), hrv = nb(x.hrv, 'HRV'); if (steps != null && !Number.isInteger(steps)) throw new Refus(`pas « ${x.pas} » n’est pas un nombre entier`); return { steps, resting_hr: hr, hrv, source: x.source || 'Import', alerte: hors(steps, 0, 60000, `${nf(steps ?? 0)} pas`) || hors(hr, 30, 120, `${nf(hr ?? 0)} bpm au repos`) || hors(hrv, 5, 250, `HRV ${nf(hrv ?? 0)}`) }; }, v => [v.steps != null && nf(v.steps) + ' pas', v.resting_hr != null && nf(v.resting_hr) + ' bpm', v.hrv != null && 'HRV ' + nf(v.hrv)].filter(Boolean).join(' · ')),
  nutrition: parJour('nutrition_days', [['calories', '', .5], ['protein_g', '', .5]], x => { const calories = nb(x.k, 'calories'); return { calories, protein_g: nb(x.p, 'protéines'), source: x.source || 'Import', alerte: hors(calories, 500, 6000, `${nf(calories ?? 0)} kcal dans la journée`) }; }, v => [v.calories != null && nf(v.calories, 0) + ' kcal', v.protein_g != null && nf(v.protein_g, 1) + ' g'].filter(Boolean).join(' · '),
    { charger: ds => ds.length ? mealDayTotals(ds.reduce((a, b) => a < b ? a : b), ds.reduce((a, b) => a > b ? a : b)) : {}, avant: (m, d, v) => m[d] ? { avant: `${nf(m[d].k, 0)} kcal · ${nf(m[d].p, 1)} g`, ...(proche(m[d].k, v.calories, 2) ? { etat: 'pareil' } : { etat: 'ignore', raison: 'des aliments détaillés sont déjà notés ce jour-là, ils comptent à la place' }) } : null }),
};

PLANS.poids = async L => {
  // L'app garde ses pesées à 0,1 kg près : 98,776 et 98,8 sont la même pesée
  const r = await parJour('body_weight_logs', [['weight', '', .0501]], x => { const w = nb(x.kg, 'poids'); if (w == null) throw new Refus('poids manquant'); return { weight: w, source: x.source || 'Import', alerte: hors(w, 40, 200, `${nf(w, 3)} kg`) }; }, v => `${nf(v.weight, 3)} ${/^lb/.test(v.unit || '') ? 'lb' : 'kg'}`)(L.map(x => x));
  const lb = Object.fromEntries((await tout('body_weight_logs', q => q.order('date'))).filter(w => /^lb/.test(w.unit || '')).map(w => [w.date, w.weight / 2.20462]));
  r.items = r.items.map(i => lb[i.date] != null && i.etat === 'conflit' && proche(lb[i.date], i.ligneSi.remplacer.weight, .0501) ? { ...i, etat: 'pareil' } : i);
  const u = i => { for (const l of [i.ligne, ...Object.values(i.ligneSi || {})]) if (l) l.unit = 'kg'; return i; }; r.items.forEach(u);
  r.apres = () => syncProfileWeight().catch(console.warn); return r;
};

// ── Muscu : une ligne de base par exercice et par jour ──────────
PLANS.muscu = async L => {
  const items = [], g = new Map();
  L.forEach(x => { try { const date = jour(x.date), reps = nb(x.reps, 'répétitions'), kg = nb(x.kg, 'charge'); if (!x.exercice) throw new Refus('exercice manquant'); if (reps == null) throw new Refus(`répétitions manquantes (${x.exercice})`); if (!Number.isInteger(reps) || reps < 0) throw new Refus(`répétitions « ${x.reps} » impossibles`);
    const k = date + '|' + x.exercice.toLowerCase(), o = g.get(k) || { ns: [], date, nom: x.exercice, series: [], src: x.source || 'Import' }; o.ns.push(x.n); o.series.push({ kg, reps }); g.set(k, o); } catch (e) { items.push(refus(e, x)); } });
  const B = [...g.values()], ds = B.map(b => b.date); if (!B.length) return { items };
  const [exos, logs, prof, habits] = await Promise.all([tout('exercises', q => q.order('position')), tout('exercise_logs', entre('date', ds)), supabase.from('gym_profile').select('*').maybeSingle(), tout('habits', q => q.order('order_index'))]);
  const u = prof.data?.units === 'lb' ? 'lb' : 'kg', id = Object.fromEntries(exos.map(e => [e.name.toLowerCase(), e.id])), kgDe = s => s.weight_kg != null ? Number(s.weight_kg) : u === 'lb' ? (Number(s.weight) || 0) / 2.20462 : Number(s.weight) || 0;
  const txt = l => l.map(s => `${s.kg == null ? '–' : nf(s.kg)}×${s.reps}`).join(', ');
  for (const b of B) {
    const exId = id[b.nom.toLowerCase()], log = exId && logs.find(l => l.exercise_id === exId && l.date === b.date && (l.sets || []).length), neuves = b.series.map((s, i) => ({ set_num: i + 1, weight_kg: s.kg, reps: s.reps, completed: true, src: b.src }));
    const zero = b.series.filter(s => !s.kg).length, base = { ns: b.ns, date: b.date, titre: `${b.date} · ${b.nom}`, nom: b.nom, nouveau: !exId, apres: txt(b.series), alerte: zero ? `${zero} série${zero > 1 ? 's' : ''} à 0 kg` : b.series.some(s => s.kg > 400 || s.reps > 100) ? 'charge ou répétitions très élevées' : null };
    if (!log) { items.push({ ...base, etat: 'neuf', sets: neuves }); continue; }
    const reste = log.sets.map(s => ({ kg: kgDe(s), reps: Number(s.reps) })), manque = neuves.filter(s => { const i = reste.findIndex(o => o.reps === s.reps && proche(o.kg, s.weight_kg || 0, .06)); if (i < 0) return true; reste.splice(i, 1); return false; });
    const avant = txt(log.sets.map(s => ({ kg: Math.round(kgDe(s) * 100) / 100, reps: s.reps })));
    items.push(manque.length ? { ...base, etat: 'conflit', avant, options: [G, ['ajouter', `Ajouter ${manque.length > 1 ? `les ${manque.length} séries manquantes` : 'la série manquante'}`], R], setsSi: { ajouter: [...log.sets, ...manque.map((s, i) => ({ ...s, set_num: log.sets.length + i + 1 }))], remplacer: neuves } } : { ...base, etat: 'pareil', avant });
  }
  const jours = [...new Set(ds)].sort(), h = habits.find(x => x.active && /muscu/.test(norm(x.name))), hl = h ? await tout('habit_logs', q => entre('date', ds)(q).eq('habit_id', h.id)) : [], etat = Object.fromEntries(hl.map(l => [l.date, l.completed]));
  if (h) { const non = jours.filter(d => etat[d] === false), vide = jours.filter(d => !(d in etat)); if (vide.length) items.push({ ns: [], titre: `Habitude « ${h.name} »`, etat: 'neuf', bonus: true, apres: `cochée ${vide.length} jour${vide.length > 1 ? 's' : ''} sans note`, hab: h.id, jours: vide });
    if (non.length) items.push({ ns: [], bonus: true, titre: `Habitude « ${h.name} »`, etat: 'conflit', avant: `notée « non » ${non.length} jour${non.length > 1 ? 's' : ''} : ${non.slice(0, 4).join(', ')}${non.length > 4 ? '…' : ''}`, apres: 'séance dans le fichier ces jours-là', options: [G, ['remplacer', 'Cocher ces jours']], hab: h.id, jours: non }); }
  const crees = [...new Set(B.filter(b => !id[b.nom.toLowerCase()]).map(b => b.nom))];
  return { items, info: [`${jours.length} séance${jours.length > 1 ? 's' : ''}`, crees.length && `${crees.length} nouvel${crees.length > 1 ? 's' : ''} exercice${crees.length > 1 ? 's' : ''}`.replace('nouvels', 'nouveaux'), !h && 'aucune habitude « Muscu » active à cocher'].filter(Boolean), executer: async (l, rap) => {
    const ids = {}, rows = []; for (const i of l.filter(i => !i.bonus)) { ids[i.nom.toLowerCase()] ??= await findOrCreateExerciseId(i.nom); rows.push({ i, row: { exercise_id: ids[i.nom.toLowerCase()], date: i.date, sets: i.sets || i.setsSi[i.choix] } }); }
    await envoyer('exercise_logs', 'user_id,exercise_id,date', rows, rap);
    // Relu juste avant d'écrire : un « non » arrivé entre-temps (fichier Habitudes du même lot) est respecté
    for (const i of l.filter(i => i.bonus && i.etat === 'neuf')) { const la = new Set((await tout('habit_logs', q => entre('date', i.jours)(q).eq('habit_id', i.hab))).map(x => x.date)); i.jours = i.jours.filter(d => !la.has(d)); if (!i.jours.length) rap.fait(i); }
    await envoyer('habit_logs', 'habit_id,date', l.filter(i => i.bonus).flatMap(i => i.jours.map((d, k) => ({ i: k ? null : i, row: { habit_id: i.hab, date: d, completed: true } }))), rap);
  } };
};

// ── Séances ─────────────────────────────────────────────────────
const SPORT = { muscu: 'muscu', musculation: 'muscu', course: 'course', running: 'course', run: 'course', course_a_pied: 'course', natation: 'natation', nage: 'natation', stretching: 'stretching', etirement: 'stretching', etirements: 'stretching' };
PLANS.seances = async L => {
  const ds = L.map(x => x.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)); if (!ds.length) return { items: L.map(x => { try { jour(x.date); } catch (e) { return refus(e, x); } }) };
  const [w, r, n, s] = await Promise.all([tout('workout_logs', entre('date', ds)), tout('running_sessions', entre('started_at', ds)), tout('swim_sessions', entre('date', ds)), tout('stretching_logs', entre('date', ds))]);
  const pris = new Set(), m = v => v == null ? 'durée non notée' : nf(v) + ' min';
  return { items: L.map(x => { try {
    const date = jour(x.date), sp = SPORT[norm(x.type)], min = nb(x.min, 'durée'), km = nb(x.km, 'distance'), source = x.source || 'Import', it = { ns: [x.n], date, titre: `${date} · ${x.type}`, apres: [km != null && nf(km, 3) + ' km', min != null && nf(min) + ' min'].filter(Boolean).join(' · ') || 'sans durée' };
    if (!sp) return { ...it, etat: 'ignore', raison: `« ${x.type || 'type vide'} » n’est pas encore pris en charge` };
    if ((min ?? 0) < 0 || (km ?? 0) < 0) throw new Refus('valeur négative');
    const allure = sp === 'course' && km && min ? min / km : null, alerte = allure && (allure > 25 || allure < 2.33) ? `${nf(min)} min pour ${nf(km)} km : gardé tel quel, hors allures et records` : min > 360 ? `${nf(min)} min, c’est très long` : null;
    const cand = { muscu: w.map(o => ({ o, id: o.id, d: o.date, min: o.duration_min })), course: r.map(o => ({ o, id: o.id, d: o.started_at, min: o.duration_sec == null ? null : o.duration_sec / 60, km: o.distance_km == null ? null : +o.distance_km })), natation: n.map(o => ({ o, id: o.id, d: o.date, min: o.duration_sec == null ? null : o.duration_sec / 60, km: o.total_distance_m / 1000 })), stretching: s.map(o => ({ o, id: o.id, d: o.date, min: o.duration_min == null ? null : +o.duration_min })) }[sp].filter(c => c.d === date && !pris.has(c.id));
    const eg = (a, b, t) => a == null || (b != null && Math.abs(a - b) <= t), meme = cand.find(c => eg(min, c.min == null ? null : +c.min, 1) && eg(km, c.km, .05));
    const base = { ...it, sp, min, km, source, alerte };
    if (meme) { pris.add(meme.id); return { ...base, etat: 'pareil', avant: m(meme.min) }; }
    const c = cand[0]; if (!c) return { ...base, etat: 'neuf' };
    pris.add(c.id); const avant = [c.km != null && nf(c.km, 3) + ' km', m(c.min)].filter(Boolean).join(' · ');
    // Séance déjà là mais sans durée : on remplit la case vide, on ne crée pas de deuxième séance
    if (sp === 'muscu' && c.min == null) return { ...base, etat: 'complete', avant, remplir: c.id };
    return { ...base, etat: 'conflit', avant, options: [G, P] };
  } catch (e) { return refus(e, x); } }), executer: async (l, rap) => {
    for (const i of l) try {
      if (i.sp === 'course') { await S.saveCourse(i.date, { km: i.km, min: i.min, source: i.source }); if (i.km) await S.cocherCardio('course', i.date, i.km); }
      else if (i.sp === 'natation') { const mt = i.km == null ? null : Math.round(i.km * 1000); await S.saveNatation(i.date, { m: mt, min: i.min, source: i.source }); if (mt) await S.cocherCardio('natation', i.date, mt); }
      else { const t = i.sp === 'muscu' ? 'workout_logs' : 'stretching_logs', q = i.remplir ? supabase.from(t).update({ duration_min: i.min }).eq('id', i.remplir) : supabase.from(t).insert({ user_id: await S.uid(), date: i.date, duration_min: i.min, source: i.source, ...(t === 'workout_logs' ? { session_name: 'Muscu' } : {}) }); const { error } = await q; if (error) throw error; }
      rap.fait(i);
    } catch (e) { rap.rate(i, e); }
  } };
};

// ── Habitudes ───────────────────────────────────────────────────
const JAMAIS = { tbc: 'TFC' }; // faute de frappe connue : jamais créée ni devinée
PLANS.habitudes = async L => {
  const OUI = ['oui', 'o', 'true', '1', 'x', 'vrai', 'fait', 'yes'], NON = ['non', 'n', 'false', '0', 'faux', 'no'];
  const ds = L.map(x => x.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)), habits = await tout('habits', q => q.order('order_index')), par = Object.fromEntries(habits.map(h => [norm(h.name), h])), logs = ds.length ? await tout('habit_logs', entre('date', ds)) : [], old = new Map(logs.map(l => [l.habit_id + l.date, l])), vus = new Set(), inconnues = {};
  const items = L.map(x => { try {
    const date = jour(x.date), k = norm(x.habitude), v = norm(x.faite), it = { ns: [x.n], date, titre: `${date} · ${x.habitude}`, apres: x.faite };
    if (!k) throw new Refus('habitude manquante'); if (JAMAIS[k]) throw new Refus(`« ${x.habitude} » n’existe pas : l’habitude s’appelle ${JAMAIS[k]}`);
    if (!v) return { ...it, etat: 'ignore', raison: 'case vide, laissée vide' };
    const done = OUI.includes(v) ? true : NON.includes(v) ? false : null; if (done == null) throw new Refus(`« ${x.faite} » : attendu oui ou non`);
    if (vus.has(k + date)) return { ...it, etat: 'ignore', raison: 'ligne en double dans le fichier' }; vus.add(k + date);
    const h = par[k], allin = /all_?in/.test(norm(x.source)), b = { ...it, nom: x.habitude, hab: h?.id, done, source: x.source || 'Import' };
    if (!h) { (inconnues[x.habitude] ||= []).push(x.n); return { ...b, etat: 'inconnue', raison: `habitude « ${x.habitude} » absente d’All In` }; }
    const o = old.get(h.id + date);
    if (o) return { ...b, etat: !!o.completed === done ? 'pareil' : 'conflit', avant: o.completed ? 'oui' : 'non', options: [G, R] };
    if (!done && allin) return { ...b, etat: 'ignore', raison: 'rien n’était noté dans All In ce jour-là : reste sans données' };
    return { ...b, etat: 'neuf' };
  } catch (e) { return refus(e, x); } });
  const nn = items.filter(i => i.etat === 'neuf' && !i.done).length;
  return { items, inconnues, info: nn ? [`${nn} « non » à noter comme jour${nn > 1 ? 's' : ''} non tenu${nn > 1 ? 's' : ''}`] : [], executer: async (l, rap, { creer }) => {
    const ids = {}; for (const nom of creer) { const { data, error } = await supabase.from('habits').insert({ user_id: await S.uid(), name: nom, active: true, order_index: habits.length }).select().single(); if (error) throw error; ids[nom] = data.id; }
    await envoyer('habit_logs', 'habit_id,date', l.map(i => ({ i, row: { habit_id: i.hab || ids[i.nom], date: i.date, completed: i.done, source: i.source } })), rap);
  } };
};

// ── Argent ──────────────────────────────────────────────────────
PLANS.argent = async (L, { taux }) => {
  const NOM = Object.fromEntries([...Object.entries(CATEGORIES), ...Object.entries(REVENUS)].flatMap(([k, l]) => [[k, k], [norm(l), k]])), cash = await tout('cash_flow_entries', q => q.order('year')), items = [], vus = new Set();
  L.forEach(x => { try {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(x.mois)) throw new Refus(`mois « ${x.mois} » illisible (attendu : AAAA-MM)`); if (x.mois > TZ.todayStr().slice(0, 7)) throw new Refus(`mois ${x.mois} dans le futur`);
    const dev = (x.devise || '').toUpperCase(); if (!/^[A-Z]{3}$/.test(dev)) throw new Refus('devise manquante'); const vals = [['expense', nb(x.depense, 'dépensé')], ['income', nb(x.recu, 'reçu')]]; if (vals.every(([, v]) => v == null)) throw new Refus('aucun montant');
    vals.forEach(([dir, v]) => {
      if (v == null) return; const k = NOM[norm(x.categorie)], juste = k && !!REVENUS[k] === (dir === 'income'), cat = juste ? k : dir === 'income' ? 'other_income' : 'other_expense', it = { ns: [x.n], titre: `${x.mois} · ${x.categorie}`, apres: `${dir === 'income' ? 'reçu' : 'dépensé'} ${nf(v)} ${dev}` };
      if (!v) { items.push({ ...it, etat: 'ignore', raison: 'montant à 0, rien à créer' }); return; }
      const cle = [x.mois, norm(x.categorie), dir, dev].join('|'); if (vus.has(cle)) { items.push({ ...it, etat: 'ignore', raison: 'ligne en double dans le fichier' }); return; } vus.add(cle);
      const la = cash.filter(c => `${c.year}-${String(c.month).padStart(2, '0')}` === x.mois && c.direction === dir && (juste ? c.category === cat : norm(c.name) === norm(x.categorie))), rate = dev === 'CHF' ? 1 : taux?.[dev];
      const memeDev = la.filter(c => (c.entered_currency || 'CHF') === dev).reduce((n, c) => n + Number(c.entered_amount ?? c.amount), 0), enChf = la.reduce((n, c) => n + Number(c.amount), 0);
      const b = { ...it, mois: x.mois, dir, cat, nom: x.categorie || 'Import', v, dev, source: x.source || 'Import', alerte: juste ? null : `catégorie « ${x.categorie} » rangée dans ${dir === 'income' ? 'Autres revenus' : 'Autres dépenses'}`, sansTaux: !rate };
      if (la.length && (proche(memeDev, v, .011) || (rate && Math.abs(enChf * rate - v) <= v * .02))) { items.push({ ...b, etat: 'pareil', alerte: null }); return; }
      items.push(la.length ? { ...b, etat: 'conflit', avant: `${la.length} ligne${la.length > 1 ? 's' : ''}, total ${memeDev ? nf(memeDev) + ' ' + dev : nf(enChf) + ' CHF'}`, options: [G, P] } : { ...b, etat: 'neuf' });
    });
  } catch (e) { items.push(refus(e, x)); } });
  return { items, executer: async (l, rap) => { const ok = []; for (const i of l) try { await S.saveArgent({ ym: i.mois, direction: i.dir, category: i.cat, name: i.nom, montant: i.v, devise: i.dev, taux, source: i.source }); rap.fait(i); ok.push(i.mois); } catch (e) { rap.rate(i, e, e.taux && `taux ${i.dev} indisponible : sans lui, le montant serait faux`); } await S.recalculerMois(ok); } };
};

// ── Objectifs ───────────────────────────────────────────────────
PLANS.objectifs = async L => {
  const old = await tout('yearly_objectives', q => q.order('year')), vus = new Set(), chiffre = s => (String(s).match(/\d+(?:[.,]\d+)?\s*[a-z%]*/i) || [''])[0].replace(/\s/g, '').toLowerCase();
  return { items: L.map(x => { try {
    if (!x.objectif) throw new Refus('objectif manquant'); const k = norm(x.objectif); const it = { ns: [x.n], titre: x.objectif }; if (vus.has(k)) return { ...it, etat: 'ignore', raison: 'ligne en double dans le fichier' }; vus.add(k);
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(x.pour) && TZ.addDays(x.pour, 0) === x.pour ? x.pour : null, an = +(x.pour?.match(/\b(20\d{2})\b/) || [])[1] || +TZ.todayStr().slice(0, 4), v = { target_value: x.vise || null, target_date: iso, result: x.resultat || null };
    const alerte = x.pour && !iso ? `date « ${x.pour} » gardée en texte, sans date précise` : null, b = { ...it, v, an, texte: iso ? '' : x.pour, source: x.source || 'Import', alerte, apres: [x.vise, x.pour, x.resultat].filter(Boolean).join(' · ') };
    const o = old.find(q => norm(q.title) === k); if (!o) { const c = chiffre(x.vise || x.objectif), s = c && /\d/.test(c) && old.find(q => q.status !== 'Abandoned' && chiffre(q.title) === c); return s ? { ...b, etat: 'conflit', avant: `ressemble à « ${s.title} »`, options: [G, P] } : { ...b, etat: 'neuf' }; }
    const cols = Object.keys(v), diff = cols.filter(c => v[c] != null && o[c] != null && String(o[c]) !== v[c]), vide = cols.filter(c => v[c] != null && o[c] == null), pick = l => Object.fromEntries(l.map(c => [c, v[c]])), avant = [o.target_value, o.target_date, o.result].filter(Boolean).join(' · ') || 'sans chiffre ni date';
    if (diff.length) return { ...b, etat: 'conflit', avant, options: [G, R], maj: { id: o.id, garder: vide.length ? pick(vide) : null, remplacer: pick([...diff, ...vide]) } };
    return vide.length ? { ...b, etat: 'complete', avant, maj: { id: o.id, garder: pick(vide) } } : { ...b, etat: 'pareil', avant, alerte: null };
  } catch (e) { return refus(e, x); } }), executer: async (l, rap) => { for (const i of l) try {
    const q = i.maj ? supabase.from('yearly_objectives').update(i.maj[i.choix || 'garder'] || {}).eq('id', i.maj.id) : supabase.from('yearly_objectives').insert({ user_id: await S.uid(), title: i.titre, year: i.an, ...i.v, description: i.texte ? 'Date visée : ' + i.texte : null, source: i.source, status: 'Active', progress_mode: 'manual', manual_progress: 0 }); const { error } = await q; if (error) throw error; rap.fait(i); } catch (e) { rap.rate(i, e); } } };
};

/** Compare un fichier à la base. Lève une erreur si la base ne répond pas : jamais d'aperçu à moitié vrai. */
export async function preparer(an, ctx = {}) {
  const trop = an.lignes.filter(l => l.trop).map(l => ({ ns: [l.n], titre: '', etat: 'erreur', raison: 'trop de colonnes : une virgule décimale sans guillemets ? (écris "15,88" ou 15.88)' }));
  const p = await PLANS[an.type](an.lignes.filter(l => !l.trop), ctx); p.items = [...p.items, ...trop]; p.items.forEach(i => { if (i.etat === 'conflit') i.choix = 'garder'; }); p.type = an.type; return p;
}

// ── 4. Écriture ────────────────────────────────────────────────
/** Envoi par paquets ; un paquet refusé est repris ligne par ligne pour savoir laquelle bloque. */
async function envoyer(table, onConflict, L, rap) {
  const user_id = await S.uid();
  for (let k = 0; k < L.length; k += 200) {
    const part = L.slice(k, k + 200), { error } = await supabase.from(table).upsert(part.map(x => ({ user_id, ...x.row })), { onConflict });
    if (!error) { part.forEach(x => x.i && rap.fait(x.i)); continue; }
    if (S.absent(error) || !error.code) { part.forEach(x => x.i && rap.rate(x.i, error)); if (S.absent(error)) { L.slice(k + 200).forEach(x => x.i && rap.rate(x.i, error)); return; } continue; }
    for (const x of part) { const r = await supabase.from(table).upsert({ user_id, ...x.row }, { onConflict }); if (x.i) r.error ? rap.rate(x.i, r.error) : rap.fait(x.i); }
  }
}
export const aEcrire = i => i.etat === 'neuf' || i.etat === 'complete' || (i.etat === 'conflit' && (i.choix !== 'garder' || !!i.ligneSi?.garder || !!i.maj?.garder)) || (i.etat === 'inconnue' && i.creer);
export async function executer(p, { creer = [] } = {}) {
  p.items.forEach(i => { if (i.etat === 'inconnue') i.creer = creer.includes(i.nom); });
  const l = p.items.filter(aEcrire), faits = [], rates = [], rap = { fait: i => faits.push(i), rate: (i, e, m) => { console.error('Import', i.titre, e); rates.push({ i, msg: m || S.expliquer(e) }); } };
  try { if (l.length) { if (p.executer) await p.executer(l, rap, { creer }); else await envoyer(p.table, p.conflit, l.map(i => ({ i, row: { date: i.date, ...(i.ligne || i.ligneSi[i.choix]) } })), rap); } }
  catch (e) { const vus = new Set([...faits, ...rates.map(r => r.i)]); l.filter(i => !vus.has(i)).forEach(i => rap.rate(i, e)); }
  if (faits.length) await p.apres?.();
  return { faits, rates };
}
