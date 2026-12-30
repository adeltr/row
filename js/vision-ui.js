// ── Fenêtres « Ma vision » : modifier, importer ────────────────
import { CHAMPS, saveVision, lireFichier } from './vision-data.js';
import { addYearlyObjective } from './objectives-data.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function feuille(titre, html, pied) {
  const bg = document.createElement('div'); bg.className = 'rl-bg';
  bg.innerHTML = `<form class="rl" role="dialog" aria-modal="true" aria-label="${esc(titre)}"><div class="rl-top"><h2>${esc(titre)}</h2><button type="button" class="rl-x" aria-label="Fermer">×</button></div><div class="rl-body">${html}</div><div class="rl-foot"><div class="rl-msg"></div><button class="rl-btn pri">${esc(pied)}</button></div></form>`;
  document.body.appendChild(bg); document.body.classList.add('ios-scroll-lock');
  const touche = e => { if (e.key === 'Escape') fermer(); }, fermer = () => { bg.remove(); document.body.classList.remove('ios-scroll-lock'); document.removeEventListener('keydown', touche); };
  document.addEventListener('keydown', touche); bg.querySelector('.rl-x').onclick = fermer;
  return { form: bg.querySelector('form'), fermer, msg: t => { bg.querySelector('.rl-msg').innerHTML = `<p class="rl-err" role="alert">${esc(t)}</p>`; } };
}
const zones = v => CHAMPS.map(([k, l, aide]) => `<label class="vs-f"><b>${esc(l)}</b><small>${esc(aide)}</small><textarea name="${k}" rows="3" maxlength="4000">${esc(v[k])}</textarea></label>`).join('');
const lire = f => Object.fromEntries(CHAMPS.map(([k]) => [k, f.elements[k].value]));

export function modifierVision(v, onDone) {
  const { form, fermer, msg } = feuille('Ma vision', zones(v), 'Enregistrer');
  form.onsubmit = async e => { e.preventDefault(); const b = form.querySelector('.pri'); b.disabled = true; try { await saveVision(lire(form)); fermer(); await onDone(); } catch (x) { console.error(x); b.disabled = false; msg('Non enregistré. Vérifie ta connexion et réessaie.'); } };
}

export async function importerVision(file, { existants, annee, onDone }) {
  const r = lireFichier(await file.text());
  if (!r) { window.allinToast?.('Ce fichier n’est pas une vision All In.', 'error'); return; }
  const deja = new Set(existants.map(t => t.trim().toLowerCase()));
  const html = `<p class="rl-sub" style="margin-top:0">Relis et corrige avant d’enregistrer. Un objectif sans date ou sans chiffre est signalé.</p>${zones(r.vision)}
    ${r.objectifs.length ? `<h3>Objectifs tirés de tes réponses</h3><ul class="rl-list">${r.objectifs.map((o, i) => { const d = deja.has(o.titre.toLowerCase()); return `<li class="vs-o"><label><input type="checkbox" name="on${i}"${d ? ' disabled' : ' checked'}><span class="rl-n"><small>${esc(o.domaine)}${d ? ' · déjà dans tes objectifs' : ''}</small></span></label><input type="text" name="t${i}" value="${esc(o.titre)}" maxlength="160" aria-label="Objectif"${d ? ' disabled' : ''}><div class="vs-d"><input type="date" name="d${i}" value="${esc(o.date)}" aria-label="Date visée"${d ? ' disabled' : ''}>${o.manque ? `<em>À préciser : ${esc(o.manque)}</em>` : ''}</div>${o.source ? `<small class="vs-s">${esc(o.source)}</small>` : ''}</li>`; }).join('')}</ul>` : ''}`;
  const { form, fermer, msg } = feuille('Importer ma vision', html, 'Enregistrer');
  const faits = new Set();
  form.onsubmit = async e => {
    e.preventDefault(); const b = form.querySelector('.pri'), E = form.elements; b.disabled = true;
    try {
      const { local } = await saveVision(lire(form));
      for (const [i, o] of r.objectifs.entries()) {
        const t = E['t' + i].value.trim(); if (!E['on' + i].checked || !t || faits.has(i)) continue;
        const date = E['d' + i].value || null;
        await addYearlyObjective({ title: t, description: [o.source, o.manque && !date ? 'À préciser : ' + o.manque : ''].filter(Boolean).join('\n') || null, year: date ? +date.slice(0, 4) : o.annee || annee, category: o.domaine || null, target_date: date, status: 'Active', progress_mode: 'manual', manual_progress: 0 });
        faits.add(i);
      }
      fermer(); window.allinToast?.(local ? 'Enregistré. La vision reste sur cet appareil tant que la table n’est pas créée.' : 'Vision et objectifs enregistrés'); await onDone();
    } catch (x) { console.error(x); b.disabled = false; msg(`Arrêté en route${faits.size ? ` : ${faits.size} objectifs déjà enregistrés` : ''}. Réessaie, rien ne sera en double.`); }
  };
}
