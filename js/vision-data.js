// ── Vision / anti-vision ───────────────────────────────────────
// Table « vision » si elle existe ; sinon, le texte reste sur l'appareil
// (préfixe allin:cache → effacé à la déconnexion, comme le reste).
import { supabase } from './supabase.js';
import { readCache, writeCache } from './local-cache.js';

export const CHAMPS = [
  ['identite', 'Je suis le genre de personne qui…', 'La phrase qui rend ta vision naturelle.'],
  ['vision', 'Ma vision', 'La vie que tu construis, même si elle évolue.'],
  ['anti', 'Mon anti-vision', 'Ce que tu refuses que ta vie devienne.'],
  ['piege', 'Le piège à surveiller', 'Le schéma qui revient quand tu es près de changer.'],
  ['non', 'Ce à quoi je dis non', 'Ce que tu ne sacrifies pas, et ce que tu laisses de côté.'],
];
const manque = e => e && (e.code === '42P01' || e.code === 'PGRST205');
const uid = async () => (await supabase.auth.getSession()).data.session?.user.id;

/** { data, local } : local = true si rien n'est synchronisé entre appareils. */
export async function loadVision() {
  const id = await uid(), { data, error } = await supabase.from('vision').select('data').maybeSingle();
  if (error && !manque(error)) throw error;
  const garde = readCache(id, 'vision')?.data || {};
  if (error) return { data: garde, local: true };
  return { data: data?.data || garde, local: false };
}
export async function saveVision(v) {
  const id = await uid(), propre = Object.fromEntries(CHAMPS.map(([k]) => [k, String(v[k] || '').trim().slice(0, 4000)]));
  const { error } = await supabase.from('vision').upsert({ user_id: id, data: propre, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error && !manque(error)) throw error;
  writeCache(id, 'vision', propre);
  return { data: propre, local: !!error };
}

/** Lit un fichier « allin-vision » ; renvoie null si ce n'en est pas un. */
export function lireFichier(txt) {
  let j; try { j = JSON.parse(txt); } catch { return null; }
  if (j?.type !== 'allin-vision') return null;
  const vision = Object.fromEntries(CHAMPS.map(([k]) => [k, typeof j.vision?.[k] === 'string' ? j.vision[k] : '']));
  const objectifs = (Array.isArray(j.objectifs) ? j.objectifs : []).filter(o => typeof o?.titre === 'string').slice(0, 30).map(o => ({
    titre: o.titre.slice(0, 160), domaine: String(o.domaine || '').slice(0, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : '', annee: Number.isInteger(o.annee) ? o.annee : null, source: String(o.source || '').slice(0, 300), manque: String(o.manque || '').slice(0, 160) }));
  return { vision, objectifs };
}
