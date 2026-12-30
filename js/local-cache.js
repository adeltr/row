// ── Dernières données connues, gardées sur l'appareil ──────────
// Sert UNIQUEMENT à l'affichage immédiat pendant que Supabase répond.
// Jamais à remplir un formulaire ni à enregistrer quoi que ce soit.
// Rangé par utilisateur, effacé à la déconnexion.

const PREFIX = 'allin:cache:';

export function readCache(uid, key) {
  if (!uid) return null;
  try { return JSON.parse(localStorage.getItem(PREFIX + uid + ':' + key)); }
  catch { return null; }
}

export function writeCache(uid, key, data) {
  if (!uid) return;
  try { localStorage.setItem(PREFIX + uid + ':' + key, JSON.stringify({ at: Date.now(), data })); }
  catch { /* stockage plein ou privé : tant pis, on charge depuis Supabase */ }
}

export function clearCache() {
  try {
    Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).forEach(k => localStorage.removeItem(k));
  } catch { /* rien à effacer */ }
}
