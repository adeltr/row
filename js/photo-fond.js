// ── Photo de fond choisie par l'utilisateur ────────────────────
// Reste sur l'appareil (localStorage), réduite. Le voile est assombri
// jusqu'à ce que le texte secondaire atteigne 4,5:1 sur la zone la plus claire.
const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b);
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);

/** Voile minimal (0,45 à 0,90) pour une couleur de fond donnée. */
export function washFor(rgb) {
  for (let w = .45; w < .9; w += .01) {
    const photo = mix(rgb, [8, 13, 22], w);                         // titres posés sur la photo
    const card = mix(photo, [20, 23, 26], .36), row = mix(card, [255, 255, 255], .08);
    const worst = lum(photo) > lum(row) ? photo : row;
    const txt = mix(worst, [255, 255, 255], .72);                   // texte le plus pâle
    if ((lum(txt) + .05) / (lum(worst) + .05) >= 4.5) return w.toFixed(2);
  }
  return '.90';
}

export async function setPhoto(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
  const s = document.createElement('canvas'); s.width = s.height = 24;
  const sc = s.getContext('2d'); sc.drawImage(img, 0, 0, 24, 24);   // moyenne par zone = ce que le flou montre
  const px = sc.getImageData(0, 0, 24, 24).data; let top = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) { const c = [px[i], px[i + 1], px[i + 2]]; if (lum(c) > lum(top)) top = c; }
  const wash = Math.max(.6, +washFor(top)).toFixed(2);
  for (const [max, q] of [[1600, .74], [1280, .68], [960, .6]]) {
    const k = Math.min(1, max / Math.max(img.width, img.height));
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const url = cv.toDataURL('image/jpeg', q);
    try { localStorage.setItem('allin:photo', url); localStorage.setItem('allin:wash', wash); apply(url, wash); return wash; }
    catch { /* trop lourde pour le stockage : on réduit encore */ }
  }
  throw new Error('Photo trop lourde pour cet appareil');
}
function apply(url, wash) {
  const st = document.documentElement.style;
  if (url) { st.setProperty('--photo', `url(${url})`); st.setProperty('--wash-user', wash); }
  else { st.removeProperty('--photo'); st.removeProperty('--wash-user'); }
}
export function resetPhoto() { localStorage.removeItem('allin:photo'); localStorage.removeItem('allin:wash'); apply(null); }
export const hasPhoto = () => !!localStorage.getItem('allin:photo');
