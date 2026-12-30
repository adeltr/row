// ── Fenêtre de saisie : ajouter ou modifier une donnée à sa vraie date ──
import * as TZ from './tz.js';
import { esc, feuille } from './feuille.js';
import * as S from './saisie-data.js';
import { CATEGORIES, REVENUS } from './releve-pdf.js';
import { loadRates } from './bilan-data.js';

const nf = (v, d = 1) => Number(v).toLocaleString('fr-CA', { maximumFractionDigits: d });
const long = d => TZ.fmtFr(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
/** « 7,5 » ou « 7.5 » → 7.5 ; vide → null ; illisible → NaN. */
export const num = s => { const t = String(s ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'); return t === '' ? null : /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
const f = (label, name, v, o = {}) => `<label class="sa-f${o.w ? ' w' : ''}"><span>${label}</span><input name="${name}" type="${o.type || 'text'}"${o.type ? '' : ` inputmode="${o.txt ? 'text' : 'decimal'}"`} value="${esc(v ?? '')}" placeholder="${esc(o.ph || '')}"${o.list ? ` list="${o.list}"` : ''}${o.max ? ` max="${o.max}"` : ''} autocomplete="off"${o.off ? ' disabled' : ''}></label>`;
const source = v => f('Source', 'source', v || S.MANUEL, { txt: true, w: true });
const hm = t => t ? String(t).slice(0, 5) : '';

// Chaque type : champs(jour, entrée) → HTML ; lire(form) → valeurs ou message d'erreur ; ecrire
const nombre = (F, k, label, { requis, min = 0, max = Infinity } = {}) => {
  const v = num(F[k].value);
  if (Number.isNaN(v)) throw new Error(`${label} : ce n’est pas un nombre.`);
  if (v == null) { if (requis) throw new Error(`${label} : il manque la valeur.`); return null; }
  if (v < min || v > max) throw new Error(`${label} : ${nf(v)} n’est pas possible.`);
  return v;
};
const auMoins = (vals, msg) => { if (vals.every(v => v == null || v === '')) throw new Error(msg); };

const FORM = {
  course: { html: (j, e) => f('Distance (km)', 'km', e?.distance_km, { ph: '5' }) + f('Durée (min)', 'min', e?.duration_sec ? +(e.duration_sec / 60).toFixed(2) : '', { ph: '30' }),
    save: async (F, d, e) => { const km = nombre(F, 'km', 'Distance'), min = nombre(F, 'min', 'Durée'); auMoins([km, min], 'Mets au moins une distance ou une durée.'); await S.saveCourse(d, { id: e?.id, km, min }); if (!e && km) await S.cocherCardio('course', d, km); }, table: 'running_sessions' },
  natation: { html: (j, e) => f('Distance (m)', 'm', e?.total_distance_m, { ph: '1000', off: !!e?.sets?.length }) + f('Durée (min)', 'min', e?.duration_sec ? +(e.duration_sec / 60).toFixed(2) : '', { ph: '30' }) + (e?.sets?.length ? '<p class="rl-sub">La distance vient de tes séries. Pour les changer, passe par Gym › Natation.</p>' : ''),
    save: async (F, d, e) => { const m = nombre(F, 'm', 'Distance'), min = nombre(F, 'min', 'Durée'); auMoins([m, min], 'Mets au moins une distance ou une durée.'); await S.saveNatation(d, { id: e?.id, m, min }); if (!e && m) await S.cocherCardio('natation', d, m); }, table: 'swim_sessions' },
  stretching: { html: (j, e) => f('Durée (min)', 'min', e?.duration_min, { ph: '15' }) + f('Notes', 'notes', e?.notes, { txt: true, w: true }),
    save: async (F, d, e) => S.saveStretching(d, { id: e?.id, min: nombre(F, 'min', 'Durée', { requis: true }), notes: F.notes.value.trim() }), table: 'stretching_logs' },
  sommeil: { jour: 'Date du réveil', html: j => f('Coucher', 'bed', hm(j.sleep?.bed_time), { type: 'time' }) + f('Lever', 'wake', hm(j.sleep?.wake_time), { type: 'time' }) + f('Heures dormies', 'h', j.sleep?.hours, { ph: '7,5' }) + source(j.sleep?.source),
    save: async (F, d) => { const hours = nombre(F, 'h', 'Heures dormies', { max: 24 }); auMoins([hours, F.bed.value, F.wake.value], 'Mets au moins une valeur.'); await S.saveJour('sleep_logs', d, { bed_time: F.bed.value || null, wake_time: F.wake.value || null, hours, source: F.source.value.trim() || null }); }, table: 'sleep_logs', deja: j => j.sleep },
  sante: { html: j => f('Pas', 'pas', j.health?.steps, { ph: '8000' }) + f('Cœur au repos (bpm)', 'fc', j.health?.resting_hr, { ph: '58' }) + f('HRV (ms)', 'hrv', j.health?.hrv, { ph: '45' }) + source(j.health?.source),
    save: async (F, d) => { const steps = nombre(F, 'pas', 'Pas'), resting_hr = nombre(F, 'fc', 'Cœur au repos'), hrv = nombre(F, 'hrv', 'HRV'); auMoins([steps, resting_hr, hrv], 'Mets au moins une valeur.'); await S.saveJour('daily_health', d, { steps: steps == null ? null : Math.round(steps), resting_hr, hrv, source: F.source.value.trim() || null }); }, table: 'daily_health', deja: j => j.health },
  poids: { html: j => f('Poids (kg)', 'kg', j.weight ? (/^lb/.test(j.weight.unit || '') ? +(j.weight.weight / 2.20462).toFixed(1) : j.weight.weight) : '', { ph: '90' }),
    save: async (F, d) => S.savePoids(d, nombre(F, 'kg', 'Poids', { requis: true, min: 30, max: 300 })), table: 'body_weight_logs', deja: j => j.weight },
  nutrition: { html: j => j.meals.length ? `<p class="rl-ctrl">${nf(j.meals.reduce((n, m) => n + +m.calories, 0), 0)} kcal viennent de ${j.meals.length} aliment${j.meals.length > 1 ? 's' : ''} noté${j.meals.length > 1 ? 's' : ''} ce jour-là. Modifie-les dans <a href="health.html">Santé › Nutrition</a> : le total suit.</p>` : f('Calories du jour', 'k', j.total?.calories, { ph: '2200' }) + f('Protéines (g)', 'p', j.total?.protein_g, { ph: '200' }) + source(j.total?.source),
    save: async (F, d) => { if (!F.k) return false; const calories = nombre(F, 'k', 'Calories'), protein_g = nombre(F, 'p', 'Protéines'); auMoins([calories, protein_g], 'Mets au moins une valeur.'); await S.saveJour('nutrition_days', d, { calories, protein_g, source: F.source.value.trim() || null }); }, table: 'nutrition_days', deja: j => j.total },
  habitudes: { html: j => j.habits.length ? `<div class="sa-hab">${j.habits.map(h => { const l = j.habitLogs.find(x => x.habit_id === h.id); return `<label><input type="checkbox" data-hab="${h.id}"${l?.completed ? ' checked' : ''}><span>${esc(h.name)}</span></label>`; }).join('')}</div>` : '<p>Aucune habitude active.</p>',
    save: async (F, d, e, j, form) => { const o = {}; form.querySelectorAll('[data-hab]').forEach(c => { if (c.checked !== !!j.habitLogs.find(x => x.habit_id === c.dataset.hab)?.completed) o[c.dataset.hab] = c.checked; }); await S.saveHabitudes(d, o); } },
  argent: { mois: true, html: (j, e) => { const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}"${v === k ? ' selected' : ''}>${l}</option>`).join(''), dv = e?.entered_currency || (e ? 'CHF' : 'CAD');
      return f('Nom', 'nom', e?.name, { txt: true, w: true, ph: 'ex. Épicerie' }) + f('Montant', 'montant', e ? e.entered_amount ?? e.amount : '') + `<label class="sa-f"><span>Devise</span><select name="devise">${[...new Set([dv, 'CAD', 'EUR', 'CHF', 'USD', 'DZD'])].map(x => `<option${x === dv ? ' selected' : ''}>${x}</option>`).join('')}</select></label><label class="sa-f w"><span>Catégorie</span><select name="cat"><optgroup label="Dépenses">${opt(CATEGORIES, e?.category)}</optgroup><optgroup label="Revenus">${opt(REVENUS, e?.category)}</optgroup></select></label>`; },
    save: async (F, d, e) => { const montant = nombre(F, 'montant', 'Montant', { requis: true }), cat = F.cat.value, name = F.nom.value.trim(); if (!name) throw new Error('Nom : il manque.');
      const ym = F.date.value.slice(0, 7); await S.saveArgent({ id: e?.id, ym, direction: REVENUS[cat] ? 'income' : 'expense', category: cat, name, montant, devise: F.devise.value, taux: F.devise.value === 'CHF' ? {} : await loadRates() }); await S.recalculerMois([ym, e && `${e.year}-${String(e.month).padStart(2, '0')}`].filter(Boolean)); }, table: 'cash_flow_entries' },
};

// ── Muscu : exercices et séries ─────────────────────────────────
const serie = (s, u) => `<div class="sa-s"><i></i><input data-p inputmode="decimal" value="${s ? esc(s.poids) : ''}" placeholder="${u}" aria-label="Charge en ${u}"><span>×</span><input data-r inputmode="numeric" value="${s ? esc(s.reps) : ''}" placeholder="rép." aria-label="Répétitions"><button type="button" data-ds aria-label="Retirer la série">×</button></div>`;
const exo = (e, u) => `<fieldset class="sa-e" data-ex="${esc(e?.exId || '')}" data-nom="${esc(e?.nom || '')}"><div class="sa-et"><input data-n list="saEx" value="${esc(e?.nom || '')}" placeholder="Exercice" aria-label="Exercice" autocomplete="off"><button type="button" data-de aria-label="Retirer l’exercice">×</button></div><div class="sa-ss">${(e?.series || [null]).map(s => serie(s, u)).join('')}</div><button type="button" class="sa-add" data-as>+ Série</button></fieldset>`;
FORM.muscu = {
  html: j => { const w = j.workouts[0], exos = j.logs.map(l => ({ exId: l.exercise_id, nom: j.exercises.find(x => x.id === l.exercise_id)?.name || 'Exercice supprimé', series: l.sets.map(s => ({ poids: S.chargeDe(s, j.units), reps: s.reps })) }));
    return f('Nom de la séance', 'titre', w?.session_name, { txt: true, ph: 'ex. Pull' }) + f('Durée (min)', 'min', w?.duration_min, { ph: '60' }) + `<datalist id="saEx">${j.exercises.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist><div class="sa-es w">${(exos.length ? exos : [null]).map(e => exo(e, j.units)).join('')}</div><button type="button" class="rl-btn w" data-ae>+ Exercice</button>`; },
  lier: (form, j) => {
    // On garde l'objet d'origine de chaque série, pour ne perdre ni RIR ni notes
    form.querySelectorAll('.sa-e').forEach((e, i) => e.querySelectorAll('.sa-s').forEach((s, k) => { s._raw = j.logs[i]?.sets[k]; }));
    form.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
      if ('as' in d) { const ss = b.previousElementSibling, last = ss.lastElementChild; ss.insertAdjacentHTML('beforeend', serie(last ? { poids: last.querySelector('[data-p]').value, reps: last.querySelector('[data-r]').value } : null, j.units)); }
      else if ('ds' in d) b.closest('.sa-s').remove(); else if ('de' in d) b.closest('.sa-e').remove();
      else if ('ae' in d) { form.querySelector('.sa-es').insertAdjacentHTML('beforeend', exo(null, j.units)); form.querySelector('.sa-e:last-child [data-n]').focus(); } });
  },
  save: async (F, d, e, j, form) => {
    const exos = [...form.querySelectorAll('.sa-e')].map(x => { const nom = x.querySelector('[data-n]').value.trim(); const series = [...x.querySelectorAll('.sa-s')].map(s => { const p = num(s.querySelector('[data-p]').value), r = num(s.querySelector('[data-r]').value); if (p == null && r == null) return null; if (!Number.isInteger(r) || r <= 0) throw new Error(`${nom || 'Exercice'} : il manque les répétitions d’une série.`); if (Number.isNaN(p)) throw new Error(`${nom} : une charge n’est pas un nombre.`); return { poids: p || 0, reps: r, raw: s._raw }; }).filter(Boolean); if (!nom && series.length) throw new Error('Il manque le nom d’un exercice.'); return { nom, exId: x.dataset.ex, nomAvant: x.dataset.nom, series }; }).filter(x => x.nom && x.series.length);
    const min = nombre(F, 'min', 'Durée'), titre = F.titre.value.trim(); if (!exos.length && min == null) throw new Error('Ajoute au moins une série ou une durée.');
    await S.saveMuscu(d, { id: j.workouts[0]?.id, titre, min: min == null ? null : Math.round(min), exos }, j);
  },
  deja: j => j.logs.length || j.workouts.length,
};

/** entree : la ligne à modifier (course, natation, stretching, argent). Les autres types vont par date. */
export async function ouvrirSaisie({ type, date, entree = null, onDone }) {
  const t = FORM[type], today = TZ.todayStr(), sh = feuille(S.TYPES[type], '<div class="rl-wait"><span class="ios-skel row"></span><span class="ios-skel row"></span></div>', 'Enregistrer');
  const pri = sh.foot.querySelector('.pri'); let jour = null, jeton = 0;
  if (date > today) date = today;
  async function charger(d) {
    const moi = ++jeton; pri.disabled = true; sh.msg('');
    try { jour = await S.lireJour(d); } catch (e) { console.error(e); if (moi === jeton) { sh.body.innerHTML = '<p class="rl-err">Impossible de lire ce jour. Vérifie ta connexion.</p>'; } return; }
    if (moi !== jeton) return;
    const deja = !entree && t.deja?.(jour), sup = entree || (deja && t.table) || (type === 'muscu' && deja);
    sh.body.innerHTML = `<div class="sa"><label class="date-line w"><span>${t.mois ? 'Mois' : t.jour || 'Date'}</span><input type="${t.mois ? 'month' : 'date'}" name="date" value="${t.mois ? d.slice(0, 7) : d}" max="${t.mois ? today.slice(0, 7) : today}"></label>${deja ? '<p class="rl-ctrl w">Déjà noté ce jour-là : tu modifies ces valeurs.</p>' : ''}${t.html(jour, entree)}${sup ? '<button type="button" class="rl-btn w sa-del">Supprimer</button>' : ''}</div>`;
    pri.disabled = false; t.lier?.(sh.form, jour);
    const inp = sh.form.elements.date;
    inp.onchange = () => { if (!inp.value) { inp.value = t.mois ? d.slice(0, 7) : d; return; } if (inp.value > inp.max) { inp.value = inp.max; sh.msg('Une date dans le futur n’est pas acceptée.'); } if (!entree && !t.mois) charger(inp.value); };
    const del = sh.body.querySelector('.sa-del');
    if (del) del.onclick = async () => {
      if (!del.dataset.sur) { del.dataset.sur = 1; del.textContent = 'Confirmer la suppression'; return; }
      del.disabled = true;
      try { if (type === 'muscu') await S.supprimerMuscu(jour, jour.workouts[0]?.id); else await S.supprimer(t.table, (entree || t.deja(jour)).id); if (type === 'argent') await S.recalculerMois([`${entree.year}-${String(entree.month).padStart(2, '0')}`]); if (type === 'poids') await (await import('./nutrition-data.js')).syncProfileWeight().catch(console.warn); sh.fermer(); window.allinToast?.('Supprimé'); await onDone?.(); }
      catch (e) { console.error(e); del.disabled = false; sh.msg(S.expliquer(e)); }
    };
  }
  sh.form.onsubmit = async ev => {
    ev.preventDefault(); if (!jour || pri.disabled) return; const F = sh.form.elements, d = t.mois ? F.date.value + '-01' : F.date.value;
    if (!d || d > today) { sh.msg('Une date dans le futur n’est pas acceptée.'); return; }
    pri.disabled = true; sh.msg('');
    try { await t.save(F, d, entree, jour, sh.form); sh.fermer(); window.haptic?.('success'); window.allinToast?.('Enregistré'); await onDone?.(d); }
    catch (e) { pri.disabled = false; if (e.code || e.taux) console.error(e); sh.msg(e.taux ? 'Le taux de change n’a pas pu être chargé. Réessaie avec une connexion : sans lui, le montant serait faux.' : e.code || !(e instanceof Error) || /fetch|network|réseau/i.test(e.message) ? S.expliquer(e) : e.message); }
  };
  await charger(date);
  return sh;
}

/** Tout ce qui est noté un jour donné, et de quoi ajouter le reste. */
export async function ouvrirJour(date, onDone) {
  const sh = feuille(long(date).replace(/^./, c => c.toUpperCase()), '<div class="rl-wait"><span class="ios-skel row"></span><span class="ios-skel row"></span><span class="ios-skel row"></span></div>', null);
  const peindre = async () => {
    let j; try { j = await S.lireJour(date); } catch (e) { console.error(e); sh.body.innerHTML = '<p class="rl-err">Impossible de lire ce jour. Vérifie ta connexion.</p>'; return; }
    const L = [], add = (type, t, s, e) => L.push({ type, t, s, e }), n = j.logs.reduce((a, l) => a + l.sets.length, 0), min = x => x == null ? 'durée non notée' : nf(x, 0) + ' min', src = x => x ? ' · ' + x : '';
    if (n || j.workouts.length) add('muscu', j.workouts[0]?.session_name || 'Muscu', `${n} série${n > 1 ? 's' : ''} · ${min(j.workouts[0]?.duration_min)}${src(j.workouts[0]?.source)}`);
    j.runs.forEach(r => add('course', 'Course', `${r.distance_km == null ? 'distance non notée' : nf(r.distance_km, 2) + ' km'} · ${min(r.duration_sec ? r.duration_sec / 60 : null)}${src(r.source)}`, r));
    j.swims.forEach(r => add('natation', 'Natation', `${nf(r.total_distance_m, 0)} m · ${min(r.duration_sec ? r.duration_sec / 60 : null)}${src(r.source)}`, r));
    j.stretch.forEach(r => add('stretching', 'Stretching', min(r.duration_min) + src(r.source), r));
    if (j.sleep) add('sommeil', 'Sommeil', [j.sleep.hours != null ? nf(j.sleep.hours, 2) + ' h' : '', j.sleep.bed_time ? 'couché à ' + hm(j.sleep.bed_time) : '', j.sleep.wake_time ? 'levé à ' + hm(j.sleep.wake_time) : ''].filter(Boolean).join(' · ') + src(j.sleep.source));
    if (j.health) add('sante', 'Pas et cœur', [j.health.steps != null && nf(j.health.steps, 0) + ' pas', j.health.resting_hr != null && nf(j.health.resting_hr) + ' bpm', j.health.hrv != null && 'HRV ' + nf(j.health.hrv)].filter(Boolean).join(' · ') + src(j.health.source));
    if (j.weight) add('poids', 'Poids', `${nf(j.weight.weight, 2)} ${/^lb/.test(j.weight.unit || '') ? 'lb' : 'kg'}${src(j.weight.source)}`);
    if (j.meals.length) add('nutrition', 'Nutrition', `${nf(j.meals.reduce((a, m) => a + +m.calories, 0), 0)} kcal · ${j.meals.length} aliment${j.meals.length > 1 ? 's' : ''}`); else if (j.total) add('nutrition', 'Nutrition', [j.total.calories != null && nf(j.total.calories, 0) + ' kcal', j.total.protein_g != null && nf(j.total.protein_g, 0) + ' g de protéines'].filter(Boolean).join(' · ') + src(j.total.source));
    if (j.habitLogs.length) add('habitudes', 'Habitudes', `${j.habitLogs.filter(l => l.completed && j.habits.some(h => h.id === l.habit_id)).length} sur ${j.habits.length}`);
    const row = (x, i) => `<li><button type="button" class="sa-row" data-i="${i}"><span class="rl-n"><b>${esc(x.t)}</b><small>${esc(x.s)}</small></span><span aria-hidden="true">›</span></button></li>`, A = j.cash.map(c => ({ type: 'argent', t: c.name, s: `${CATEGORIES[c.category] || REVENUS[c.category] || c.category} · ${c.direction === 'income' ? '+' : ''}${nf(c.entered_amount ?? c.amount, 2)} ${c.entered_currency || 'CHF'}${src(c.source)}`, e: c })), all = [...L, ...A];
    sh.body.innerHTML = `${L.length ? `<ul class="rl-list">${L.map(row).join('')}</ul>` : '<p class="rl-sub" style="margin-top:0">Rien de noté ce jour-là.</p>'}<h3>Ajouter</h3><div class="sa-types">${Object.entries(S.TYPES).map(([k, l]) => `<button type="button" data-t="${k}">${l}</button>`).join('')}</div>${A.length ? `<details class="rq-hist"><summary>Argent du mois (${A.length})</summary><ul class="rl-list">${A.map((x, i) => row(x, L.length + i)).join('')}</ul></details>` : ''}`;
    sh.body.onclick = e => { const b = e.target.closest('button'); if (!b) return; const x = b.dataset.i != null ? all[b.dataset.i] : null; if (!x && !b.dataset.t) return; ouvrirSaisie({ type: x ? x.type : b.dataset.t, date, entree: x?.e || null, onDone: async () => { await peindre(); await onDone?.(); } }); };
  };
  await peindre();
}
