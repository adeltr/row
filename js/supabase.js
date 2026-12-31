// Supabase JS v2.121.0, bundled locally (esbuild) — no CDN at runtime
import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// « Qui suis-je ? » vient de la session gardée sur l'appareil, sans appel réseau à
// chaque action : une réponse perdue laissait des pages entières en chargement.
// Les droits restent contrôlés par Supabase à chaque requête (jeton + RLS).
supabase.auth.getUser = async () => {
  const { data, error } = await supabase.auth.getSession();
  return { data: { user: data?.session?.user ?? null }, error: error ?? null };
};

// Expose for non-module scripts (topbar.js, time-blocking.js)
window.__supabase = supabase;
