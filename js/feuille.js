// ── Feuille en verre avec un formulaire (vision, saisie, import) ──
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** pied = texte du bouton principal, ou null pour une feuille sans validation. */
export function feuille(titre, html, pied) {
  const bg = document.createElement('div'); bg.className = 'rl-bg';
  bg.innerHTML = `<form class="rl" role="dialog" aria-modal="true" aria-label="${esc(titre)}" novalidate><div class="rl-top"><h2>${esc(titre)}</h2><button type="button" class="rl-x" aria-label="Fermer">×</button></div><div class="rl-body">${html}</div>${pied == null ? '' : `<div class="rl-foot"><div class="rl-msg"></div><button class="rl-btn pri">${esc(pied)}</button></div>`}</form>`;
  document.body.appendChild(bg); document.body.classList.add('ios-scroll-lock');
  const touche = e => { if (e.key === 'Escape') fermer(); };
  const fermer = () => { bg.remove(); if (!document.querySelector('.rl-bg')) document.body.classList.remove('ios-scroll-lock'); document.removeEventListener('keydown', touche); };
  document.addEventListener('keydown', touche); bg.querySelector('.rl-x').onclick = fermer;
  const form = bg.querySelector('form'); form.addEventListener('submit', e => e.preventDefault());
  return { form, body: bg.querySelector('.rl-body'), foot: bg.querySelector('.rl-foot'), fermer, titre: t => { bg.querySelector('h2').textContent = t; }, msg: t => { const m = bg.querySelector('.rl-msg'); if (m) m.innerHTML = t ? `<p class="rl-err" role="alert">${esc(t)}</p>` : ''; } };
}
