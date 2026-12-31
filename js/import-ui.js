// ── Fenêtre d'import CSV : choisir, vérifier, importer, rapport ──
import { esc, feuille } from './feuille.js';
import { analyser, preparer, executer, aEcrire, NOMS } from './import-csv.js';
import { loadRates } from './bilan-data.js';
import { expliquer } from './saisie-data.js';

const pl = (n, w) => `${n.toLocaleString('fr-CA')} ${w.split(' ').map(x => n > 1 && !/s$/.test(x) ? x + 's' : x).join(' ')}`;
const COLS = { Muscu: 'date, exercice, série, kg, répétitions, source', Séances: 'date, type, durée_min, distance_km, source', Sommeil: 'date, coucher, lever, heures, source', Santé: 'date, fc_repos, hrv, pas, source', Poids: 'date, kg, source', Nutrition: 'date, calories, protéines_g, source', Habitudes: 'date, habitude, faite, source', Argent: 'mois, catégorie, dépensé, reçu, devise, source', Objectifs: 'objectif, chiffre_visé, date_visée, résultat, source' };
const ORDRE = ['habitudes', 'muscu', 'seances', 'sommeil', 'sante', 'poids', 'nutrition', 'argent', 'objectifs'];
const lignes = l => l.reduce((n, i) => n + i.ns.length, 0);
const ref = i => i.ns.length ? `ligne${i.ns.length > 1 ? 's' : ''} ${i.ns.length > 4 ? `${i.ns[0]} à ${i.ns.at(-1)}` : i.ns.join(', ')}` : '';

/** seul : n'accepter qu'un type (« argent » depuis Finances). La base est la même que dans Bilan. */
export function ouvrirImport(onDone, { seul = null } = {}) {
  const TITRE = seul ? `Importer : ${NOMS[seul]}` : 'Importer des données';
  const sh = feuille(TITRE, '', 'Importer'); sh.foot.hidden = true;
  const go = sh.foot.querySelector('.pri'); let plans = [], occupe = false;

  function accueil(err) {
    sh.foot.hidden = true;
    sh.body.innerHTML = `${err ? `<div class="rl-err" role="alert">${esc(err)}</div>` : ''}<label class="rl-drop"><input type="file" accept=".csv,.tsv,.txt,text/csv" multiple hidden><b>Choisir un ou plusieurs CSV</b><span>${seul ? `Colonnes : ${COLS[NOMS[seul]]}` : 'Le type est reconnu d’après les titres de colonnes'}</span></label>
      <ul class="rl-pts"><li>Tu vois tout avant : nouvelles lignes, doublons, conflits, erreurs.</li><li>Rien n’est remplacé sans ton accord. Le même fichier importé deux fois n’ajoute rien.</li><li>Les valeurs bizarres sont gardées telles quelles et signalées. Une case vide reste vide.</li></ul>
      ${seul ? '' : `<details><summary>Colonnes acceptées</summary><ul class="rl-pts" style="margin-top:0">${Object.entries(COLS).map(([k, v]) => `<li><b>${k}</b> : ${v}</li>`).join('')}</ul></details>`}`;
    const z = sh.body.querySelector('.rl-drop'), inp = z.querySelector('input');
    inp.onchange = () => inp.files.length && lire([...inp.files]);
    z.ondragover = e => { e.preventDefault(); z.classList.add('on'); }; z.ondragleave = () => z.classList.remove('on'); z.ondrop = e => { e.preventDefault(); lire([...e.dataTransfer.files]); };
  }

  async function lire(files) {
    sh.body.innerHTML = '<div class="rl-wait"><span class="ios-skel lg"></span><span class="ios-skel row"></span><span class="ios-skel row"></span><p>Comparaison avec tes données…</p></div>'; sh.foot.hidden = true; plans = [];
    const an = []; for (const f of files) { let a; try { a = analyser(await f.text()); } catch (e) { console.error(e); a = { type: null }; } an.push({ nom: f.name, ...a }); }
    const ctx = { taux: an.some(a => a.type === 'argent') ? await loadRates() : null };
    for (const a of an) {
      if (!a.type) { plans.push({ nom: a.nom, refus: a.vide ? 'Fichier vide.' : `Colonnes non reconnues : ${(a.colonnes || []).slice(0, 6).join(', ') || 'aucune'}.` }); continue; }
      if (seul && a.type !== seul) { plans.push({ nom: a.nom, refus: `Ce fichier contient « ${NOMS[a.type]} ». Importe-le depuis Bilan › Données.` }); continue; }
      if (!a.lignes.length) { plans.push({ nom: a.nom, type: a.type, refus: `${NOMS[a.type]} : les titres sont là, mais aucune ligne.` }); continue; }
      if (plans.some(p => p.type === a.type && !p.refus)) { plans.push({ nom: a.nom, refus: `Un autre fichier « ${NOMS[a.type]} » est déjà ouvert. Importe celui-ci ensuite, pour que les doublons entre les deux soient repérés.` }); continue; }
      try { plans.push({ nom: a.nom, ...await preparer(a, ctx), taux: ctx.taux }); }
      catch (e) { console.error('Import', e); accueil(e.code || /fetch|network/i.test(e.message || '') ? expliquer(e).replace('Non enregistré', 'Comparaison impossible') : 'Ce fichier n’a pas pu être comparé à tes données. Rien n’a été importé.'); return; }
    }
    if (plans.every(p => p.refus)) { accueil(plans.map(p => `${p.nom} : ${p.refus}`).join(' ')); return; }
    // Les habitudes d'abord : un « non » du fichier passe avant la coche automatique d'une séance
    plans.sort((a, b) => ORDRE.indexOf(a.type) - ORDRE.indexOf(b.type)); revue();
  }

  const li = (i, q) => `<li class="im-l"><span class="rl-n"><b>${esc(i.titre || ref(i))}</b><small>${esc(q)}</small></span></li>`;
  const bloc = (titre, l, q, ouvert) => l.length ? `<details${ouvert ? ' open' : ''}><summary>${titre}</summary><ul class="rl-list">${l.slice(0, 40).map(i => li(i, q(i))).join('')}</ul>${l.length > 40 ? `<p class="rl-sub" style="margin-top:8px">et ${l.length - 40} de plus</p>` : ''}</details>` : '';
  function carte(p, k) {
    if (p.refus) return `<section class="im"><div class="rl-err"><b>${esc(p.nom)}</b> ${esc(p.refus)}</div></section>`;
    const E = e => p.items.filter(i => i.etat === e), conf = E('conflit'), ds = p.items.map(i => i.date || i.mois).filter(Boolean).sort(), neuf = E('neuf').filter(i => !i.bonus), al = p.items.filter(i => i.alerte && i.etat !== 'pareil'), taux = p.items.some(i => i.sansTaux && i.etat !== 'pareil');
    const kp = [['Nouvelles', lignes(neuf)], ['Complétées', lignes(E('complete'))], ['Déjà là', lignes(E('pareil'))], ['À choisir', conf.length], ['Ignorées', lignes(E('ignore')) + lignes(E('inconnue'))], ['Erreurs', lignes(E('erreur'))]].filter(([n, v], i) => v || i === 0);
    return `<section class="im"><h3>${NOMS[p.type]}</h3><p class="rl-sub">${esc([p.nom, ds.length && (ds[0] === ds.at(-1) ? ds[0] : `du ${ds[0]} au ${ds.at(-1)}`), ...(p.info || [])].filter(Boolean).join(' · '))}</p>
      <div class="im-k">${kp.map(([n, v]) => `<div><b>${v.toLocaleString('fr-CA')}</b><span>${n}</span></div>`).join('')}</div>
      ${taux ? '<p class="rl-err">Le taux de change n’a pas pu être chargé : ces montants ne seront pas importés. Réessaie avec une connexion.</p>' : ''}
      ${Object.entries(p.inconnues || {}).map(([n, l]) => `<label class="im-c"><input type="checkbox" data-creer="${k}" value="${esc(n)}"><span>Créer l’habitude « ${esc(n)} » (${pl(l.length, 'ligne')})</span></label>`).join('')}
      ${conf.length ? `<details open><summary>À choisir (${conf.length})</summary>${conf.length > 1 ? `<div class="bl-switch im-t"><button type="button" data-tout="${k}" data-c="garder">Tout garder</button><button type="button" data-tout="${k}" data-c="autre">Tout prendre du fichier</button></div>` : ''}<ul class="rl-list">${conf.slice(0, 60).map(i => `<li><span class="rl-n"><b>${esc(i.titre)}</b><small>All In : ${esc(i.avant)}</small><small>Fichier : ${esc(i.apres)}</small></span><div class="rl-act"><select data-conf="${k}" data-i="${p.items.indexOf(i)}" aria-label="Choix pour ${esc(i.titre)}">${i.options.map(([v, t]) => `<option value="${v}"${i.choix === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div></li>`).join('')}</ul>${conf.length > 60 ? `<p class="rl-sub" style="margin-top:8px">et ${conf.length - 60} autres : utilise les deux boutons ci-dessus.</p>` : ''}</details>` : ''}
      ${bloc(`Valeurs inhabituelles (${al.length})`, al, i => `${i.alerte}${ref(i) ? ' · ' + ref(i) : ''}`, al.length < 6)}
      ${bloc(`Erreurs (${E('erreur').length})`, E('erreur'), i => `${ref(i)} : ${i.raison}`, true)}
      ${bloc(`Ignorées (${lignes(E('ignore')) + lignes(E('inconnue'))})`, [...E('inconnue'), ...E('ignore')], i => `${i.raison}${ref(i) ? ' · ' + ref(i) : ''}`)}
      ${bloc('Aperçu des lignes à importer', p.items.filter(i => i.etat === 'neuf' || i.etat === 'complete'), i => i.apres)}</section>`;
  }
  function revue() {
    const y = sh.body.scrollTop, op = [...sh.body.querySelectorAll('details')].map(d => d.open), crees = new Set([...sh.body.querySelectorAll('[data-creer]:checked')].map(c => c.dataset.creer + c.value));
    sh.body.innerHTML = plans.map(carte).join('');
    sh.body.querySelectorAll('details').forEach((d, i) => { if (op.length) d.open = op[i]; }); sh.body.querySelectorAll('[data-creer]').forEach(c => { c.checked = crees.has(c.dataset.creer + c.value); }); sh.body.scrollTop = y; bouton();
  }
  const creer = k => [...sh.body.querySelectorAll(`[data-creer="${k}"]:checked`)].map(c => c.value);
  function bouton() {
    const n = plans.reduce((a, p, k) => p.refus ? a : a + lignes(p.items.filter(i => aEcrire(i) && !i.bonus && !i.sansTaux)) + p.items.filter(i => i.bonus && aEcrire(i)).length + creer(k).reduce((x, nom) => x + p.inconnues[nom].length, 0), 0);
    sh.foot.hidden = false; go.disabled = !n; go.textContent = n ? `Importer ${pl(n, 'ligne')}` : 'Rien de nouveau à importer';
  }
  sh.body.addEventListener('change', e => { const d = e.target.dataset; if (d.conf != null) { plans[d.conf].items[d.i].choix = e.target.value; bouton(); } else if (d.creer != null) bouton(); });
  sh.body.addEventListener('click', e => { const b = e.target.closest('[data-tout]'); if (!b) return; plans[b.dataset.tout].items.filter(i => i.etat === 'conflit').forEach(i => { i.choix = b.dataset.c === 'garder' ? 'garder' : i.options.at(-1)[0] === 'remplacer' && i.options.length > 2 ? 'ajouter' : i.options.at(-1)[0]; }); revue(); });

  sh.form.onsubmit = async ev => {
    ev.preventDefault(); if (occupe || go.disabled) return; occupe = true; go.disabled = true; const R = [];
    for (const [k, p] of plans.entries()) { if (p.refus) continue; go.textContent = `Import : ${NOMS[p.type]}…`; const r = await executer(p, { creer: creer(k) }); R.push({ p, ...r }); }
    occupe = false; sh.foot.hidden = true; const ko = R.some(r => r.rates.length); window.haptic?.(ko ? 'light' : 'success'); sh.titre('Rapport d’import');
    sh.body.innerHTML = R.map(({ p, faits, rates }) => {
      const F = f => lignes(faits.filter(f)), er = p.items.filter(i => i.etat === 'erreur'), nf = [['Créées', F(i => i.etat === 'neuf' || i.etat === 'inconnue' || (i.etat === 'conflit' && i.choix === 'ajouter'))], ['Complétées', F(i => i.etat === 'complete' || (i.etat === 'conflit' && i.choix === 'garder'))], ['Remplacées', F(i => i.etat === 'conflit' && i.choix === 'remplacer')], ['Ignorées', lignes(p.items.filter(i => i.etat !== 'erreur' && !faits.includes(i) && !rates.some(r => r.i === i)))], ['Erreurs', lignes(er) + lignes(rates.map(r => r.i))]].filter(([, v], i) => v || i === 0);
      const bonus = faits.filter(i => i.bonus).reduce((n, i) => n + i.jours.length, 0);
      return `<section class="im"><h3>${NOMS[p.type]}</h3><div class="im-k">${nf.map(([n, v]) => `<div><b>${v.toLocaleString('fr-CA')}</b><span>${n}</span></div>`).join('')}</div>${bonus ? `<p class="rl-sub" style="margin-top:8px">Habitude Muscu cochée ${bonus} jour${bonus > 1 ? 's' : ''}.</p>` : ''}${bloc(`Non importées (${rates.length})`, rates.map(r => ({ ...r.i, raison: r.msg })), i => `${ref(i)}${ref(i) ? ' : ' : ''}${i.raison}`, true)}${bloc(`Lignes en erreur (${er.length})`, er, i => `${ref(i)} : ${i.raison}`, true)}</section>`;
    }).join('') + `${ko ? '<p class="rl-err">Tu peux relancer le même fichier : ce qui est déjà passé sera reconnu.</p>' : ''}<button type="button" class="rl-btn pri" id="imFin">${seul ? 'Voir dans Finances' : 'Voir dans Bilan'}</button><button type="button" class="rl-btn" id="imEncore">Importer d’autres fichiers</button>`;
    sh.body.scrollTop = 0; sh.body.querySelector('#imFin').onclick = sh.fermer; sh.body.querySelector('#imEncore').onclick = () => { sh.titre(TITRE); accueil(); };
    await onDone?.(R.flatMap(r => r.faits).map(i => i.mois).filter(Boolean).sort().at(-1));
  };
  accueil();
}
