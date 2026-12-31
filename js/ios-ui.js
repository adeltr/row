// ── Petits comportements iOS partagés ──────────────────────────
// 1. countUp : un chiffre qui défile jusqu'à sa valeur
// 2. Une seule infobulle pour tous les graphiques :
//    - <svg data-scrub='[{"x":..,"y":..,"t":".."}]'> : curseur vertical qui suit le doigt
//    - n'importe quel élément avec data-tip="texte"

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function countUp(el, to, fmt = v => String(Math.round(v)), ms = 600) {
  if (!el) return;
  const from = Number(el.dataset.v ?? 0) || 0;
  el.dataset.v = to;
  if (reduced() || from === to) { el.textContent = fmt(to); return; }
  const token = el._cu = {};
  const t0 = performance.now();
  const step = now => {
    if (el._cu !== token) return;
    const p = Math.min(1, (now - t0) / ms);
    el.textContent = fmt(p === 1 ? to : from + (to - from) * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** Attribut data-scrub prêt à insérer dans un <svg>. */
export const scrubAttr = pts => `data-scrub="${escAttr(JSON.stringify(pts))}"`;

let tip = null;
function tipEl() {
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'ios-tip';
    tip.setAttribute('role', 'status');
    document.body.appendChild(tip);
  }
  return tip;
}
function showTip(text, x, y) {
  const el = tipEl();
  el.textContent = text;
  el.classList.add('show');
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
  el.style.top = (y - h - 14 < 50 ? y + 18 : y - h - 14) + 'px';
}
let active = null, ancre = null; // ancre : l'élément montré et sa hauteur à ce moment-là
const ancrer = el => { ancre = { el, y: el.getBoundingClientRect().top }; };
function hide() {
  ancre = null;
  if (tip) tip.classList.remove('show');
  if (active) { active.querySelector('.ios-scrub')?.remove(); active = null; }
}

function scrub(svg, clientX) {
  let pts; try { pts = JSON.parse(svg.dataset.scrub); } catch { return; }
  const m = svg.getScreenCTM();
  if (!pts.length || !m) return;
  const vx = (clientX - m.e) / m.a;
  const p = pts.reduce((a, b) => Math.abs(b.x - vx) < Math.abs(a.x - vx) ? b : a);
  if (active && active !== svg) hide();
  active = svg;
  let g = svg.querySelector('.ios-scrub');
  if (!g) {
    g = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    g.setAttribute('class', 'ios-scrub');
    g.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(g);
  }
  const H = svg.viewBox.baseVal.height;
  g.setAttribute('x1', p.x); g.setAttribute('x2', p.x);
  g.setAttribute('y1', 0); g.setAttribute('y2', H);
  showTip(p.t, m.a * p.x + m.e, m.d * p.y + m.f);
  ancrer(svg);
}

function onPoint(e) {
  const svg = e.target.closest?.('svg[data-scrub]');
  if (svg) { scrub(svg, e.clientX); return; }
  const t = e.target.closest?.('[data-tip]');
  if (t && t.dataset.tip) {
    if (active) hide();
    const r = t.getBoundingClientRect();
    showTip(t.dataset.tip, r.left + r.width / 2, r.top);
    ancrer(t);
    return;
  }
  hide();
}
document.addEventListener('pointerdown', onPoint, { passive: true });
document.addEventListener('pointermove', onPoint, { passive: true });
// L'annonce d'un défilement peut arriver après le toucher : on ne ferme que si le graphique a bougé
window.addEventListener('scroll', () => { if (!ancre || !ancre.el.isConnected || Math.abs(ancre.el.getBoundingClientRect().top - ancre.y) > 4) hide(); }, { passive: true });
