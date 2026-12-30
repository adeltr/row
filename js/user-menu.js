import { signOut } from './auth.js';
import { supabase } from './supabase.js';
import { setPhoto, resetPhoto, hasPhoto } from './photo-fond.js';

const CSS = `
.um-wrap { position: relative; display: inline-block; }
.um-btn {
  display: inline-flex; align-items: center; gap: 7px;
  padding: 6px 12px;
  background: rgba(255,255,255,0.04);
  border: 1px solid rgba(255,255,255,0.07);
  border-radius: 8px;
  color: rgba(255,255,255,0.5);
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  font-size: 11px; font-weight: 600; letter-spacing: 0.08em;
  cursor: pointer; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; max-width: 200px;
  transition: background 0.15s, color 0.15s;
  -webkit-tap-highlight-color: transparent;
}
.um-btn:hover { background: rgba(255,255,255,0.08); color: #FAFAFA; }
.um-dot { width: 6px; height: 6px; border-radius: 50%; background: #3DD0FF; flex-shrink: 0; }
.um-dropdown {
  position: absolute; top: calc(100% + 6px); right: 0;
  min-width: 210px;
  background: #131316;
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 10px; padding: 8px;
  display: none; z-index: 200;
  box-shadow: 0 8px 32px rgba(0,0,0,0.55);
}
.um-dropdown.open { display: block; }
.um-email {
  display: block; padding: 7px 8px 10px;
  font-size: 11px; color: rgba(255,255,255,0.38);
  word-break: break-all; border-bottom: 1px solid rgba(255,255,255,0.07);
  margin-bottom: 6px;
}
.um-signout {
  display: block; width: 100%; padding: 8px 9px;
  background: none; border: none; border-radius: 6px;
  color: rgba(255,100,100,0.8);
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  font-size: 12px; font-weight: 600; letter-spacing: 0.06em;
  text-align: left; cursor: pointer;
  transition: background 0.15s;
}
.um-signout:hover { background: rgba(239,68,68,0.1); }
`;

export async function initUserMenu() {
  const container = document.getElementById('user-menu');
  if (!container) return;

  // Session locale : pas d'aller-retour réseau juste pour afficher le menu
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return;

  if (!document.getElementById('um-style')) {
    const style = document.createElement('style');
    style.id = 'um-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  container.innerHTML = `
    <div class="um-wrap">
      <button class="um-btn" id="um-toggle" type="button" aria-label="Compte">${(user.email || "?")[0].toUpperCase()}</button>
      <div class="um-dropdown" id="um-dropdown">
        <span class="um-email">${user.email}</span>
        <label class="um-item">Changer la photo de fond<input type="file" id="um-photo" accept="image/*" hidden></label>
        <button class="um-item" id="um-photo-reset" type="button">Photo d’origine</button>
        <button class="um-signout" id="um-signout" type="button">Se déconnecter</button>
      </div>
    </div>
  `;

  const toggle   = document.getElementById('um-toggle');
  const dropdown = document.getElementById('um-dropdown');

  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown.classList.toggle('open');
  });
  document.addEventListener('click', () => dropdown.classList.remove('open'));
  document.getElementById('um-signout').addEventListener('click', signOut);

  // Photo de fond : reste sur cet appareil, jamais envoyée
  const reset = document.getElementById('um-photo-reset');
  reset.hidden = !hasPhoto();
  dropdown.querySelector('label').addEventListener('click', e => e.stopPropagation());
  document.getElementById('um-photo').addEventListener('click', e => e.stopPropagation());
  document.getElementById('um-photo').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { await setPhoto(f); reset.hidden = false; window.allinToast?.('Photo de fond changée'); }
    catch (err) { console.error(err); window.allinToast?.('Cette photo n’a pas pu être utilisée. Essaie un JPEG.', 'error'); }
    dropdown.classList.remove('open');
  });
  reset.addEventListener('click', () => { resetPhoto(); reset.hidden = true; });
}
