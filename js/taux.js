// ── Taux de change depuis le CHF, devise de base d'All In ──────
// Un VPN ou un bloqueur de publicité peut couper un service : on essaie le suivant,
// puis les derniers taux reçus sur cet appareil (une semaine au plus).
const DEVISES = ['USD', 'EUR', 'GBP', 'CAD', 'DZD'];
const CLE = 'allin:taux', AGE_MAX = 7 * 864e5;
const SOURCES = [
  ['https://open.er-api.com/v6/latest/CHF', d => d.rates],
  ['https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/chf.json', d => Object.fromEntries(DEVISES.map(k => [k, d.chf[k.toLowerCase()]]))],
];

/** { CHF: 1, CAD: 1.7, … }, ou null si aucun taux fiable n'est disponible. */
export async function chargerTaux() {
  for (const [url, lire] of SOURCES) {
    const stop = new AbortController(), delai = setTimeout(() => stop.abort(), 5000);
    try {
      const recus = lire(await (await fetch(url, { signal: stop.signal })).json());
      if (!DEVISES.every(k => recus[k] > 0)) continue;
      const taux = { CHF: 1 };
      DEVISES.forEach(k => { taux[k] = recus[k]; });
      try { localStorage.setItem(CLE, JSON.stringify({ le: Date.now(), taux })); } catch { /* stockage plein : pas grave */ }
      return taux;
    } catch (e) { console.warn('Taux de change', url, e); }
    finally { clearTimeout(delai); }
  }
  try {
    const garde = JSON.parse(localStorage.getItem(CLE));
    if (garde && Date.now() - garde.le < AGE_MAX) return garde.taux;
  } catch { /* rien de gardé */ }
  return null;
}
