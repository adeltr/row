// Supabase JS v2.121.0, bundled locally (esbuild) — no CDN at runtime
import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Expose for non-module scripts (topbar.js, time-blocking.js)
window.__supabase = supabase;
