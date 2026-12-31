// ── Fenêtre d'import d'un relevé PDF ───────────────────────────
// Rien n'est enregistré avant « Importer ». Chaque ligne reste modifiable.
import * as Cf from './cashflow-data.js';
import * as Fin from './finance-data.js';
import { lirePdf, extraire, classer, abonnements, retenir, marchand, CATEGORIES, REVENUS } from './releve-pdf.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = v => Number(v).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const jour = d => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const pl = (n, w) => `${n} ${w.split(' ').map(x => n > 1 ? x + 's' : x).join(' ')}`;
const DEVISES = ['CAD', 'EUR', 'CHF', 'USD', 'GBP', 'DZD'];
const ERREURS = {
  image: 'Ce PDF est une image (scan ou photo), sans texte à lire. Télécharge le relevé officiel depuis le site de ta banque.',
  mot_de_passe: 'Ce PDF est protégé et le mot de passe n’a pas été donné.',
  illisible: 'Ce fichier n’a pas pu être lu. Vérifie que c’est bien un PDF.',
  vide: 'Aucune opération trouvée dans ce PDF. Le format de cette banque n’est peut-être pas encore reconnu.',
};

/** taux : { CAD: 1.7, … } depuis le CHF, ou null s'ils n'ont pas pu être chargés. */
export function ouvrirReleve({ taux, chargerTaux, onDone }) {
  const bg = document.createElement('div');
  bg.className = 'rl-bg';
  bg.innerHTML = `<div class="rl" role="dialog" aria-modal="true" aria-labelledby="rlT"><div class="rl-top"><h2 id="rlT">Importer un relevé</h2><button type="button" class="rl-x" aria-label="Fermer">×</button></div><div class="rl-body" id="rlBody"></div><div class="rl-foot" id="rlFoot" hidden></div></div>`;
  document.body.appendChild(bg); document.body.classList.add('ios-scroll-lock');
  const body = bg.querySelector('#rlBody'), foot = bg.querySelector('#rlFoot');
  const fermer = () => { bg.remove(); document.body.classList.remove('ios-scroll-lock'); document.removeEventListener('keydown', touche); };
  const touche = e => { if (e.key === 'Escape') fermer(); };
  document.addEventListener('keydown', touche);
  bg.querySelector('.rl-x').onclick = fermer;

  let ops = [], abos = [], devise = 'CAD', infos = [], existants = null, toutVoir = false;

  function accueil(erreur) {
    foot.hidden = true;
    body.innerHTML = `${erreur ? `<div class="rl-err" role="alert">${esc(erreur)}</div>` : ''}
      <label class="rl-drop"><input type="file" accept="application/pdf,.pdf" multiple hidden><b>Choisir un ou plusieurs PDF</b><span>Relevé de compte ou de carte de crédit</span></label>
      <ul class="rl-pts"><li>Chaque dépense est classée automatiquement, tu corriges avant d’importer.</li><li>Avec deux ou trois mois de relevés, les abonnements cachés ressortent mieux.</li><li>Le PDF est lu sur ton appareil. Il n’est ni envoyé ni gardé ; seules les lignes importées vont dans All In.</li></ul>`;
    const z = body.querySelector('.rl-drop'), inp = z.querySelector('input');
    inp.onchange = () => inp.files.length && lire([...inp.files]);
    z.ondragover = e => { e.preventDefault(); z.classList.add('on'); }; z.ondragleave = () => z.classList.remove('on');
    z.ondrop = e => { e.preventDefault(); lire([...e.dataTransfer.files]); };
  }

  const motDePasse = faux => new Promise(res => {
    body.innerHTML = `<form class="rl-mdp"><p>${faux ? 'Mot de passe incorrect.' : 'Ce relevé est protégé.'} Entre son mot de passe, il n’est pas gardé.</p><input type="password" autocomplete="off" aria-label="Mot de passe du PDF" required><button class="rl-btn pri">Ouvrir</button></form>`;
    const f = body.querySelector('form'); f.querySelector('input').focus(); f.onsubmit = e => { e.preventDefault(); const v = f.querySelector('input').value; attente(); res(v); };
  });
  const attente = () => { body.innerHTML = '<div class="rl-wait"><span class="ios-skel lg"></span><span class="ios-skel row"></span><span class="ios-skel row"></span><span class="ios-skel row"></span><p>Lecture du relevé…</p></div>'; };

  async function lire(files) {
    attente(); ops = []; infos = []; let err = null; const refs = new Set();
    for (const f of files) {
      try {
        const r = extraire(await lirePdf(f, motDePasse));
        if (!r.operations.length) throw new Error('vide');
        r.operations.forEach(o => { if (!refs.has(o.ref)) { refs.add(o.ref); ops.push(o); } });
        infos.push({ nom: f.name, ...r }); if (r.devise) devise = r.devise;
      } catch (e) { console.error('Relevé', e); err = `${f.name} : ${ERREURS[e.message] || ERREURS.illisible}`; }
    }
    if (!ops.length) { accueil(err || ERREURS.vide); return; }
    if (!taux) taux = await chargerTaux?.();
    ops = classer(ops).sort((a, b) => a.date < b.date ? 1 : -1);
    try { await comparer(); } catch (e) { console.error(e); accueil('Connexion impossible : je ne peux pas vérifier les doublons. Réessaie dans un instant.'); return; }
    if (err) infos.push({ erreur: err });
    revue();
  }

  /** Même somme telle que saisie ; sinon même service, à 3 % près une fois converti (abonnement noté à la main en CHF). */
  function memeMontant(e, o) {
    if (e.entered_amount != null) return Math.abs(Number(e.entered_amount) - o.montant) < .005 && (!e.entered_currency || e.entered_currency === devise);
    const b = devise === 'CHF' ? o.montant : taux && o.montant / taux[devise];
    return !!b && marchand(e.name) === marchand(o.nom) && Math.abs(Number(e.amount) - b) <= b * .03;
  }
  /** Repère ce qui est déjà dans All In : même référence, ou même montant le même mois. */
  async function comparer() {
    const mois = [...new Set(ops.map(o => o.date.slice(0, 7)))];
    const [ent, subs] = await Promise.all([Promise.all(mois.map(m => Cf.loadEntries(+m.slice(5), +m.slice(0, 4)))), Fin.loadSubs()]);
    existants = { subs }; const lignes = ent.flat(), refs = new Set(lignes.map(e => /#(\w+)$/.exec(e.notes || '')?.[1]).filter(Boolean)), libres = lignes.filter(e => !/#\w+$/.test(e.notes || ''));
    ops.forEach(o => {
      o.deja = refs.has(o.ref);
      const i = o.deja ? -1 : libres.findIndex(e => +o.date.slice(5, 7) === e.month && +o.date.slice(0, 4) === e.year && (e.direction === 'income') === (o.sens === 'credit') && memeMontant(e, o));
      if (i >= 0) { o.double = libres[i].name; libres.splice(i, 1); }
      o.on = !o.deja && !o.double && o.cat !== 'ignorer';
    });
    abos = abonnements(ops, subs.map(s => s.name)).filter(a => !a.deja).map(a => ({ ...a, on: a.sur }));
  }

  const opt = o => Object.entries({ ...(o.sens === 'credit' ? REVENUS : CATEGORIES), ignorer: 'Ne pas compter' }).map(([k, l]) => `<option value="${k}"${o.cat === k ? ' selected' : ''}>${l}</option>`).join('');
  function revue() {
    const ok = ops.filter(o => !o.deja), dep = ops.filter(o => o.on && o.sens === 'debit'), rev = ops.filter(o => o.on && o.sens === 'credit'), S = a => a.reduce((s, o) => s + o.montant, 0), dejaN = ops.length - ok.length;
    const par = {}; dep.forEach(o => par[o.cat] = (par[o.cat] || 0) + o.montant); const cats = Object.entries(par).sort((a, b) => b[1] - a[1]), tot = S(dep) || 1;
    const ctrl = infos.filter(i => i.controle || i.erreur || i.operations), doute = ok.filter(o => o.on && (!o.sur || o.incertain)), liste = toutVoir ? ops : [...doute, ...ops.filter(o => !doute.includes(o))].slice(0, 60);
    const y = body.scrollTop;
    body.innerHTML = `
      ${ctrl.map(i => i.erreur ? `<div class="rl-err">${esc(i.erreur)}</div>` : `<div class="rl-ctrl ${i.controle ? (i.controle.ok ? 'ok' : 'ko') : ''}"><b>${esc(i.nom)}</b> ${pl(i.operations.length, 'opération')}. ${i.controle ? (i.controle.ok ? 'Le total concorde avec le solde du relevé.' : `Écart de ${nf(Math.abs(i.controle.ecart))} avec le solde : il manque ou il y a en trop une ligne, vérifie.`) : 'Le relevé n’indique pas de solde : je ne peux pas vérifier le total. Parcours la liste.'}</div>`).join('')}
      <div class="rl-kpis"><div><span>Dépenses</span><b>${nf(S(dep))}</b></div><div><span>Entrées</span><b>${nf(S(rev))}</b></div><label><span>Devise</span><select id="rlDev">${DEVISES.map(d => `<option${d === devise ? ' selected' : ''}>${d}</option>`).join('')}</select></label></div>
      ${cats.length ? `<h3>Où est parti l’argent</h3><div class="rl-cats">${cats.map(([c, v]) => `<div><span>${CATEGORIES[c]}</span><i><em style="width:${v / cats[0][1] * 100}%"></em></i><b>${nf(v)}</b><small>${Math.round(v / tot * 100)} %</small></div>`).join('')}</div>` : ''}
      ${abos.length ? `<h3>Abonnements détectés</h3><p class="rl-sub">Cochés, ils s’ajoutent à ta liste d’abonnements.</p><ul class="rl-list">${abos.map((a, i) => `<li><label><input type="checkbox" data-abo="${i}"${a.on ? ' checked' : ''}><span class="rl-n"><b>${esc(a.nom)}</b><small>${esc(a.raison)} · prochain vers le ${jour(a.prochain)}</small></span></label><b class="rl-m">${nf(a.montant)}</b></li>`).join('')}</ul>` : ''}
      <h3>Opérations</h3><p class="rl-sub">${[doute.length ? `${pl(doute.length, 'ligne')} à vérifier, en premier` : 'Tout est classé', dejaN ? `${dejaN} déjà importée${dejaN > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</p>
      <ul class="rl-list">${liste.map(o => { const i = ops.indexOf(o), q = o.deja ? 'déjà importée' : o.double ? `ressemble à « ${o.double} », déjà dans All In` : o.cat === 'ignorer' ? 'virement ou remboursement de carte' : !o.sur ? 'catégorie à vérifier' : o.incertain ? 'dépense ou entrée ? à vérifier' : '';
        return `<li class="${o.on ? '' : 'off'}"><label><input type="checkbox" data-op="${i}"${o.on ? ' checked' : ''}${o.deja ? ' disabled' : ''}><span class="rl-n"><b>${esc(o.nom)}</b><small>${jour(o.date)}${q ? ` · <em>${esc(q)}</em>` : ''}</small></span></label><b class="rl-m${o.sens === 'credit' ? ' in' : ''}">${o.sens === 'credit' ? '+' : ''}${nf(o.montant)}</b><div class="rl-act"><select data-cat="${i}" aria-label="Catégorie de ${esc(o.nom)}"${o.deja ? ' disabled' : ''}>${opt(o)}</select>${o.incertain ? `<button type="button" data-sens="${i}">${o.sens === 'debit' ? 'C’est une entrée' : 'C’est une dépense'}</button>` : ''}</div></li>`; }).join('')}</ul>
      ${!toutVoir && ops.length > 60 ? `<button type="button" class="rl-btn" id="rlAll">Voir les ${ops.length} lignes</button>` : ''}`;
    body.scrollTop = y;
    const n = dep.length + rev.length, a = abos.filter(x => x.on).length, bloc = devise !== 'CHF' && !taux;
    foot.hidden = false;
    foot.innerHTML = `${bloc ? `<p class="rl-err">Le taux ${devise} n’a pas pu être chargé. Un VPN ou un bloqueur de publicité peut le couper. Sans lui, les montants seraient faux.</p><button type="button" class="rl-btn" id="rlTaux">Réessayer le taux</button>` : !n && !a ? `<p class="rl-sub">${ops.every(o => o.deja) ? 'Toutes ces opérations sont déjà dans All In.' : 'Coche au moins une ligne pour importer.'}</p>` : ''}<button type="button" class="rl-btn pri" id="rlGo"${(!n && !a) || bloc ? ' disabled' : ''}>Importer ${[n && pl(n, 'ligne'), a && pl(a, 'abonnement')].filter(Boolean).join(' et ') || ''}</button>`;
    foot.querySelector('#rlGo').onclick = importer;
    foot.querySelector('#rlTaux')?.addEventListener('click', async e => {
      e.target.disabled = true; e.target.textContent = 'Chargement du taux…';
      taux = await chargerTaux?.();
      if (taux) { // les doublons se comparent avec le taux ; on garde ce que tu as décoché
        const coches = ops.map(o => o.on);
        try { await comparer(); ops.forEach((o, i) => { o.on = o.on && coches[i]; }); } catch (x) { console.error(x); }
      }
      revue();
    });
  }

  body.addEventListener('change', e => {
    const t = e.target, d = t.dataset;
    if (d.op) ops[d.op].on = t.checked;
    else if (d.abo) abos[d.abo].on = t.checked;
    else if (d.cat) { const o = ops[d.cat], cle = o.nom; retenir(o.libelle, t.value); ops.forEach(x => { if (x === o || (x.nom === cle && x.sens === o.sens && !x.deja)) { x.cat = t.value; x.sur = true; x.on = x.cat !== 'ignorer' && !x.double; } }); }
    else if (t.id === 'rlDev') { devise = t.value; comparer().then(revue, () => {}); return; } else return;
    revue();
  });
  body.addEventListener('click', e => {
    if (e.target.id === 'rlAll') { toutVoir = true; revue(); }
    const s = e.target.dataset?.sens; if (s) { const o = ops[s]; o.sens = o.sens === 'debit' ? 'credit' : 'debit'; o.incertain = false; Object.assign(o, classer([o])[0]); o.on = o.cat !== 'ignorer'; revue(); }
  });

  async function importer() {
    const go = foot.querySelector('#rlGo'); go.disabled = true; go.textContent = 'Import en cours…';
    const r = devise === 'CHF' ? 1 : taux[devise], base = v => Math.round(v / r * 100) / 100, pris = ops.filter(o => o.on), nomAbo = new Set([...abos.filter(a => a.on).map(a => a.nom), ...existants.subs.map(s => s.name)]);
    let ids = [], subs = [];
    try {
      if (pris.length) ids = (await Cf.addEntries(pris.map(o => ({ month: +o.date.slice(5, 7), year: +o.date.slice(0, 4), direction: o.sens === 'credit' ? 'income' : 'expense', category: o.cat, name: o.nom.slice(0, 80), amount: base(o.montant), entered_currency: devise, entered_amount: o.montant, is_recurring: o.cat === 'subscriptions' || nomAbo.has(o.nom), notes: `Relevé du ${o.date} #${o.ref}` })))).map(x => x.id);
      for (const a of abos.filter(x => x.on)) subs.push((await Fin.addSub({ name: a.nom.slice(0, 80), amount: base(a.montant), period: 'monthly', renewal: a.prochain, entered_amount: a.montant, entered_currency: devise })).id);
    } catch (e) {
      console.error('Import', e);
      // Pas d'import à moitié : on retire ce qui est passé
      let reste = false; try { if (ids.length) await Cf.deleteEntries(ids); for (const id of subs) await Fin.deleteSub(id); } catch { reste = true; }
      revue(); foot.insertAdjacentHTML('afterbegin', `<p class="rl-err" role="alert">${reste ? 'L’import s’est arrêté en route. Relance-le : les lignes déjà passées seront reconnues.' : 'L’import a échoué, rien n’a été enregistré. Vérifie ta connexion et réessaie.'}</p>`); return;
    }
    const mois = [...new Set(pris.map(o => o.date.slice(0, 7)))].sort();
    const suite = async () => { for (const m of mois) await Cf.computeMonthlySnapshot(+m.slice(5), +m.slice(0, 4)).catch(console.error); await onDone?.(mois.at(-1)); };
    foot.hidden = true; window.haptic?.('success');
    body.innerHTML = `<div class="rl-ok"><svg viewBox="0 0 48 48" width="56" height="56" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="24" cy="24" r="20"/><path d="M15 25l6 6 12-13"/></svg><b>Import terminé</b><p>${[ids.length && pl(ids.length, 'ligne'), subs.length && pl(subs.length, 'abonnement')].filter(Boolean).join(' et ')}, sur ${pl(mois.length || 1, 'mois').replace('moiss', 'mois')}.</p><button type="button" class="rl-btn pri" id="rlFin">Voir mes dépenses</button><button type="button" class="rl-btn" id="rlUndo">Annuler cet import</button></div>`;
    body.querySelector('#rlFin').onclick = fermer;
    body.querySelector('#rlUndo').onclick = async e => { e.target.disabled = true; try { if (ids.length) await Cf.deleteEntries(ids); for (const id of subs) await Fin.deleteSub(id); await suite(); fermer(); window.allinToast?.('Import annulé'); } catch (x) { console.error(x); e.target.disabled = false; window.allinToast?.('Annulation impossible, réessaie.', 'error'); } };
    await suite();
  }
  accueil();
}
