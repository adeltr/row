// library.html — script de la page (extrait du HTML)
import * as TZ from '../tz.js';
import { requireAuth } from '../auth.js';
import { initUserMenu } from '../user-menu.js';
import * as LibData from '../library-data.js';
import * as ObjData from '../objectives-data.js';

const user = await requireAuth();
initUserMenu();

// ── Helpers ────────────────────────────────────────────────────────────────
function esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
const DIFF_LABELS = { easy:'Easy', medium:'Medium', hard:'Hard', expert:'Expert' };
const NOTE_TYPE_ICONS = { note:'📝', quote:'💬', idea:'💡', summary:'📋' };
const CAT_ICONS_LIB = { finance:'💰', tech:'💻', strategy:'♟️', philosophy:'🧠', science:'🔬', fiction:'📖', 'self-help':'🌱', business:'📈', other:'📚' };

function stars(n, max=5) {
  return Array.from({length:max}, (_,i) => `<span class="lib-rating-star">${i < (n||0) ? '⭐' : '☆'}</span>`).join('');
}
function priorityStars(n) {
  return `<span class="lib-book-priority">${Array.from({length:5}, (_,i) => `<span class="lib-star">${i < n ? '★' : '☆'}</span>`).join('')}</span>`;
}
function daysSince(dateStr) {
  if (!dateStr) return null;
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
}

// ── Tab system ─────────────────────────────────────────────────────────────
function switchLibTab(name, animate = false) {
  localStorage.setItem('library:active_tab', name);
  document.querySelectorAll('.lib-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('[data-lib-panel]').forEach(p => {
    if (p.dataset.libPanel === name) {
      p.removeAttribute('hidden');
      if (animate) { p.classList.remove('tab-slide-in'); void p.offsetWidth; p.classList.add('tab-slide-in'); }
    } else {
      p.setAttribute('hidden', '');
      p.classList.remove('tab-slide-in');
    }
  });
  if (name === 'queue' && !_queueLoaded) loadQueue();
  if (name === 'reading') loadReading();
  if (name === 'completed') loadCompleted();
}
document.querySelectorAll('.lib-tab').forEach(btn => btn.addEventListener('click', () => {
  window.haptic && window.haptic('light');
  switchLibTab(btn.dataset.tab, true);
}));

// ── State ──────────────────────────────────────────────────────────────────
let _queueLoaded = false;
let _monthlyObjs = [], _yearlyObjs = [];

// Pre-load objectives for linking
async function loadObjectives() {
  try {
    const now = new Date();
    [_monthlyObjs, _yearlyObjs] = await Promise.all([
      ObjData.loadMonthlyObjectives(now.getFullYear(), now.getMonth() + 1),
      ObjData.loadYearlyObjectives(now.getFullYear()),
    ]);
  } catch {}
}
loadObjectives();

// ── Realtime ───────────────────────────────────────────────────────────────
LibData.subscribeBooks(() => {
  const active = localStorage.getItem('library:active_tab') || 'queue';
  if (active === 'queue')     loadQueue();
  if (active === 'reading')   loadReading();
  if (active === 'completed') loadCompleted();
});

// ── READING QUEUE ──────────────────────────────────────────────────────────
async function loadQueue() {
  _queueLoaded = true;
  const cat    = document.getElementById('libFilterCat').value;
  const sortBy = document.getElementById('libSortBy').value;
  const query  = document.getElementById('libSearch').value.trim();
  let books;
  if (query) books = (await LibData.searchBooks(query)).filter(b => b.status === 'queue');
  else       books = await LibData.loadBooks({ status: 'queue', category: cat || undefined, sortBy });
  renderQueue(books);
}

function renderQueue(books) {
  const grid  = document.getElementById('libQueueGrid');
  const empty = document.getElementById('libQueueEmpty');
  if (!books.length) { grid.innerHTML = ''; empty.hidden = false; return; }
  empty.hidden = true;
  grid.innerHTML = books.map(b => `
    <div class="lib-book-card" data-id="${b.id}">
      <div class="lib-book-top">
        <div class="lib-book-cover">${CAT_ICONS_LIB[b.category] || '📚'}</div>
        <div class="lib-book-info">
          <div class="lib-book-title" title="${esc(b.title)}">${esc(b.title)}</div>
          <div class="lib-book-author">${esc(b.author || '—')}</div>
          <div class="lib-book-badges">
            ${b.category ? `<span class="lib-badge">${esc(b.category)}</span>` : ''}
            ${b.difficulty ? `<span class="lib-badge">${DIFF_LABELS[b.difficulty]||b.difficulty}</span>` : ''}
            ${b.pages ? `<span class="lib-badge">${b.pages} pages</span>` : ''}
          </div>
        </div>
      </div>
      <div class="lib-book-meta">
        ${priorityStars(b.priority || 0)}
        ${b.estimated_hours ? `<span>${b.estimated_hours}h est.</span>` : ''}
        ${b.linked_objective_id || b.linked_yearly_id ? `<span class="lib-badge gold">Linked</span>` : ''}
      </div>
      ${b.tags && b.tags.length ? `<div class="lib-book-badges">${(b.tags||[]).map(t=>`<span class="lib-badge">${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="lib-book-actions">
        <button class="lib-action-btn primary" data-id="${b.id}" data-action="start">Commencer</button>
        <button class="lib-action-btn" data-id="${b.id}" data-action="edit">Modifier</button>
        <button class="lib-action-btn danger" data-id="${b.id}" data-action="del">Supprimer</button>
      </div>
    </div>`).join('');

  grid.querySelectorAll('[data-action="start"]').forEach(btn =>
    btn.addEventListener('click', e => { e.stopPropagation(); startReading(btn.dataset.id); }));
  grid.querySelectorAll('[data-action="edit"]').forEach(btn =>
    btn.addEventListener('click', e => { e.stopPropagation(); const b = books.find(x=>x.id===btn.dataset.id); openBookModal(b); }));
  grid.querySelectorAll('[data-action="del"]').forEach(btn =>
    btn.addEventListener('click', e => { e.stopPropagation(); deleteBook(btn.dataset.id); }));
  grid.querySelectorAll('.lib-book-card').forEach(card =>
    card.addEventListener('click', () => openDetailModal(card.dataset.id)));
}

async function startReading(id) {
  await LibData.updateBook(id, { status: 'reading', started_at: TZ.todayStr() });
  loadQueue();
}
async function deleteBook(id) {
  if (!confirm('Supprimer ce livre ?')) return;
  await LibData.deleteBook(id);
  loadQueue();
}

// ── CURRENTLY READING ──────────────────────────────────────────────────────
async function loadReading() {
  const books = await LibData.loadBooks({ status: 'reading' });
  renderReading(books);
}

function renderReading(books) {
  const list  = document.getElementById('libReadingList');
  const empty = document.getElementById('libReadingEmpty');
  const stats = document.getElementById('libReadingStats');
  stats.innerHTML = `
    <div style="background:var(--bg-card);border-radius:10px;padding:10px 16px;font-size:12px;color:var(--text-tertiary)">
      <span style="font-family:var(--font-mono);font-size:18px;font-weight:800;color:var(--text-primary)">${books.length}</span>
      <span style="margin-left:6px">En cours</span>
    </div>`;
  if (!books.length) { list.innerHTML = ''; empty.hidden = false; return; }
  empty.hidden = true;
  list.innerHTML = books.map(b => {
    const pct = b.pages && b.current_page ? Math.min(100, Math.round(b.current_page / b.pages * 100)) : 0;
    const days = daysSince(b.started_at);
    return `<div class="lib-reading-card" data-id="${b.id}">
      <div class="lib-reading-top">
        <div class="lib-book-cover" style="width:50px;height:68px;font-size:26px">${CAT_ICONS_LIB[b.category]||'📚'}</div>
        <div style="flex:1;min-width:0">
          <div class="lib-reading-title">${esc(b.title)}</div>
          <div class="lib-reading-author">${esc(b.author||'—')}</div>
          <div class="lib-book-badges">
            ${b.category ? `<span class="lib-badge">${esc(b.category)}</span>` : ''}
            ${b.difficulty ? `<span class="lib-badge">${DIFF_LABELS[b.difficulty]||b.difficulty}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="lib-progress-label">
        <span>${b.current_page||0}${b.pages ? ' / '+b.pages+' pages' : ' pages read'}</span>
        <span>${pct}%</span>
      </div>
      <div class="lib-progress-track"><div class="lib-progress-fill" style="width:${pct}%"></div></div>
      <div class="lib-page-input-row">
        <input class="lib-page-input" type="number" placeholder="Page actuelle" value="${b.current_page||''}" data-id="${b.id}" min="0" max="${b.pages||9999}">
        <button class="lib-page-save-btn" data-id="${b.id}">Enregistrer</button>
      </div>
      <div class="lib-reading-meta">${days !== null ? `Started ${days} day${days!==1?'s':''} ago` : ''}${b.pages && pct > 0 && days ? ` · ~${Math.round((b.pages - b.current_page) / Math.max(1, (b.current_page/Math.max(1,days))))} days remaining` : ''}</div>
      <div class="lib-reading-actions">
        <button class="lib-action-btn primary" data-id="${b.id}" data-action="complete">Terminé</button>
        <button class="lib-action-btn" data-id="${b.id}" data-action="notes">Notes</button>
        <button class="lib-action-btn" data-id="${b.id}" data-action="back">Remettre à lire</button>
      </div>
    </div>`;
  }).join('');

  list.querySelectorAll('.lib-page-save-btn').forEach(btn => btn.addEventListener('click', async () => {
    const input = list.querySelector(`.lib-page-input[data-id="${btn.dataset.id}"]`);
    const page = parseInt(input.value);
    if (!isNaN(page) && page >= 0) { await LibData.updateReadingProgress(btn.dataset.id, page); loadReading(); }
  }));
  list.querySelectorAll('[data-action="complete"]').forEach(btn =>
    btn.addEventListener('click', () => openCompleteModal(btn.dataset.id, books)));
  list.querySelectorAll('[data-action="notes"]').forEach(btn =>
    btn.addEventListener('click', () => openDetailModal(btn.dataset.id)));
  list.querySelectorAll('[data-action="back"]').forEach(btn =>
    btn.addEventListener('click', async () => { await LibData.updateBook(btn.dataset.id, { status: 'queue' }); loadReading(); }));
}

function openCompleteModal(id, books) {
  const book = books.find(b => b.id === id);
  let selectedRating = 0;
  const ov = document.createElement('div');
  ov.className = 'lib-modal-overlay';
  ov.innerHTML = `<div class="lib-modal">
    <div class="lib-modal-title">Mark "${esc(book?.title||'')}" as completed</div>
    <div class="lib-modal-field">
      <label class="lib-modal-label">Note</label>
      <div class="lib-complete-rating" id="cmRating">
        ${[1,2,3,4,5].map(i=>`<span class="lib-complete-star" data-val="${i}">⭐</span>`).join('')}
      </div>
    </div>
    <div class="lib-modal-field">
      <label class="lib-modal-label">À retenir (facultatif)</label>
      <textarea class="lib-modal-input" id="cmTakeaways" style="min-height:80px;resize:vertical" placeholder="Qu’as-tu appris ?"></textarea>
    </div>
    <div class="lib-modal-field">
      <label class="lib-modal-label">Notes personnelles (facultatif)</label>
      <textarea class="lib-modal-input" id="cmNotes" style="min-height:60px;resize:vertical" placeholder="Thoughts, reflections…"></textarea>
    </div>
    <div class="lib-modal-actions">
      <button class="lib-modal-cancel" id="cmCancel">Annuler</button>
      <button class="lib-modal-save" id="cmSave">Terminer la lecture</button>
    </div>
  </div>`;
  document.body.appendChild(ov);

  const ratingStars = ov.querySelectorAll('.lib-complete-star');
  ratingStars.forEach(s => {
    s.addEventListener('click', () => { selectedRating = parseInt(s.dataset.val); ratingStars.forEach(x => x.classList.toggle('sel', parseInt(x.dataset.val) <= selectedRating)); });
  });
  document.getElementById('cmCancel').addEventListener('click', () => ov.remove());
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  document.getElementById('cmSave').addEventListener('click', async () => {
    const takeaways = document.getElementById('cmTakeaways').value.trim();
    const notes     = document.getElementById('cmNotes').value.trim();
    await LibData.updateBook(id, {
      status: 'completed',
      finished_at: TZ.todayStr(),
      rating: selectedRating || null,
      key_takeaways: takeaways ? [takeaways] : [],
      personal_notes: notes || null,
    });
    ov.remove();
    loadReading();
  });
}

// ── COMPLETED ──────────────────────────────────────────────────────────────
async function loadCompleted() {
  const [books, stats, byMonth] = await Promise.all([
    LibData.loadBooks({ status: 'completed', sortBy: 'date' }),
    LibData.loadBookStats(),
    LibData.loadCompletedByMonth(),
  ]);
  renderStats(stats);
  renderCompletedCharts(books, byMonth);
  renderCompleted(books);
}

function renderStats(s) {
  const grid = document.getElementById('libStatsGrid');
  grid.innerHTML = [
    { val: s.completed,          label: 'Total terminés' },
    { val: s.completedThisYear,  label: 'Cette année' },
    { val: s.totalPages > 999 ? Math.round(s.totalPages/1000)+'k' : s.totalPages, label: 'Pages lues' },
    { val: s.avgRating ? '⭐ '+s.avgRating : '—', label: 'Note moyenne' },
    { val: s.reading,            label: 'In progress' },
    { val: s.queue,              label: 'In queue' },
  ].map(x => `<div class="lib-stat-card"><div class="lib-stat-val">${x.val ?? 0}</div><div class="lib-stat-label">${x.label}</div></div>`).join('');
}

function renderCompletedCharts(books, byMonth) {
  // Bar chart: last 12 months
  const svg = document.getElementById('libBarSvg');
  const now = new Date();
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
    months.push({ key, label: ['J','F','M','A','M','J','J','A','S','O','N','D'][d.getMonth()], count: byMonth[key] || 0 });
  }
  const max = Math.max(...months.map(m => m.count), 1);
  const W = 260, H = 100, PAD = 16, slotW = W / months.length;
  const barW = Math.min(14, slotW - 4);
  svg.innerHTML = months.map((m, i) => {
    const x = i * slotW + slotW / 2;
    const barH = (m.count / max) * (H - PAD * 2);
    const y = H - PAD - barH;
    return `<rect x="${x - barW/2}" y="${y}" width="${barW}" height="${barH}" rx="3" fill="#6B93FF" opacity="${m.count ? '0.85' : '0.15'}"/>
    <text x="${x}" y="${H - 3}" text-anchor="middle" font-size="7" fill="rgba(255,255,255,0.35)" font-family="inherit">${m.label}</text>
    ${m.count ? `<text x="${x}" y="${y - 3}" text-anchor="middle" font-size="8" fill="rgba(255,255,255,0.6)" font-family="inherit">${m.count}</text>` : ''}`;
  }).join('');

  // Category donut
  const catDonut = document.getElementById('libCatDonut');
  const catLegend = document.getElementById('libCatLegend');
  const catCounts = {};
  for (const b of books) { if (b.category) catCounts[b.category] = (catCounts[b.category]||0)+1; }
  const cats = Object.entries(catCounts).sort((a,b)=>b[1]-a[1]);
  if (!cats.length) { catDonut.innerHTML = ''; catLegend.innerHTML = '<span style="color:var(--text-tertiary);font-size:12px">Aucune donnée</span>'; return; }
  const total = cats.reduce((s,[,v])=>s+v, 0);
  const PALETTE = ['#6B93FF','#3DD0FF','#ffffff','#6B93FF','#FF8A6E','#FF8A6E','#E07658'];
  let angle = -90;
  const cx=50, cy=50, r=38, ri=22;
  let paths='', legend='';
  cats.forEach(([cat,count],i) => {
    const sweep = (count/total)*360;
    const a1=angle*Math.PI/180, a2=(angle+sweep)*Math.PI/180;
    const x1=cx+r*Math.cos(a1),y1=cy+r*Math.sin(a1),x2=cx+r*Math.cos(a2),y2=cy+r*Math.sin(a2);
    const xi1=cx+ri*Math.cos(a1),yi1=cy+ri*Math.sin(a1),xi2=cx+ri*Math.cos(a2),yi2=cy+ri*Math.sin(a2);
    const large=sweep>180?1:0;
    const color=PALETTE[i%PALETTE.length];
    paths+=`<path d="M${x1},${y1} A${r},${r} 0 ${large} 1 ${x2},${y2} L${xi2},${yi2} A${ri},${ri} 0 ${large} 0 ${xi1},${yi1} Z" fill="${color}" opacity="0.9"/>`;
    legend+=`<div style="display:flex;align-items:center;gap:5px;margin-bottom:3px"><span style="width:9px;height:9px;border-radius:2px;background:${color};flex-shrink:0"></span><span style="font-size:12px;color:var(--text-secondary)">${esc(cat)} <span style="color:var(--text-tertiary)">(${count})</span></span></div>`;
    angle+=sweep;
  });
  catDonut.innerHTML=paths;
  catLegend.innerHTML=legend;
}

function renderCompleted(books) {
  const list  = document.getElementById('libCompletedList');
  const empty = document.getElementById('libCompletedEmpty');
  if (!books.length) { list.innerHTML=''; empty.hidden=false; return; }
  empty.hidden = true;
  list.innerHTML = books.map(b => {
    const takeaway = (b.key_takeaways||[])[0] || b.personal_notes || '';
    return `<div class="lib-completed-card" data-id="${b.id}">
      <div style="font-size:28px;flex-shrink:0">${CAT_ICONS_LIB[b.category]||'📚'}</div>
      <div class="lib-completed-info">
        <div class="lib-completed-title">${esc(b.title)}</div>
        <div class="lib-completed-meta">${esc(b.author||'')}${b.finished_at ? ' · terminé le '+new Date(b.finished_at).toLocaleDateString('fr-CA',{day:'numeric',month:'short',year:'numeric'}) : ''}</div>
        ${b.rating ? `<div class="lib-rating">${stars(b.rating)}</div>` : ''}
        ${takeaway ? `<div class="lib-completed-takeaway">${esc(takeaway)}</div>` : ''}
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('.lib-completed-card').forEach(card =>
    card.addEventListener('click', () => openDetailModal(card.dataset.id)));
}

// ── BOOK ADD / EDIT MODAL ──────────────────────────────────────────────────
function openBookModal(book = null) {
  const isEdit = !!book;
  let selectedPriority = book?.priority || 3;
  const ov = document.createElement('div');
  ov.className = 'lib-modal-overlay';
  ov.innerHTML = `<div class="lib-modal">
    <div class="lib-modal-title">${isEdit ? 'Modifier le livre' : 'Ajouter un livre'}</div>
    <div class="lib-modal-row">
      <div class="lib-modal-field" style="flex:2">
        <label class="lib-modal-label">Titre *</label>
        <input class="lib-modal-input" id="lmTitle" type="text" placeholder="Titre du livre" value="${esc(book?.title||'')}">
      </div>
      <div class="lib-modal-field" style="flex:1">
        <label class="lib-modal-label">Auteur</label>
        <input class="lib-modal-input" id="lmAuthor" type="text" placeholder="Nom de l’auteur" value="${esc(book?.author||'')}">
      </div>
    </div>
    <div class="lib-modal-row">
      <div class="lib-modal-field">
        <label class="lib-modal-label">Catégorie</label>
        <select class="lib-modal-input" id="lmCat">
          <option value="">—</option>
          ${['finance','tech','strategy','philosophy','science','fiction','self-help','business','other'].map(c=>`<option value="${c}" ${book?.category===c?'selected':''}>${c}</option>`).join('')}
        </select>
      </div>
      <div class="lib-modal-field">
        <label class="lib-modal-label">Difficulté</label>
        <select class="lib-modal-input" id="lmDiff">
          <option value="">—</option>
          ${['easy','medium','hard','expert'].map(d=>`<option value="${d}" ${book?.difficulty===d?'selected':''}>${DIFF_LABELS[d]}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="lib-modal-row">
      <div class="lib-modal-field">
        <label class="lib-modal-label">Pages</label>
        <input class="lib-modal-input" id="lmPages" type="number" placeholder="ex. 320" value="${book?.pages||''}">
      </div>
      <div class="lib-modal-field">
        <label class="lib-modal-label">Heures estimées</label>
        <input class="lib-modal-input" id="lmHours" type="number" step="0.5" placeholder="ex. 6" value="${book?.estimated_hours||''}">
      </div>
    </div>
    <div class="lib-modal-field">
      <label class="lib-modal-label">Priorité</label>
      <div class="lib-priority-row" id="lmPriorityRow">
        ${[1,2,3,4,5].map(i=>`<button type="button" class="lib-priority-btn ${(book?.priority||3)===i?'sel':''}" data-val="${i}">${'★'.repeat(i)}</button>`).join('')}
      </div>
    </div>
    <div class="lib-modal-field">
      <label class="lib-modal-label">Étiquettes (séparées par des virgules)</label>
      <input class="lib-modal-input" id="lmTags" type="text" placeholder="ex. investissement, à lire" value="${esc((book?.tags||[]).join(', '))}">
    </div>
    <div class="lib-modal-row">
      <div class="lib-modal-field">
        <label class="lib-modal-label">Lié à l’objectif du mois</label>
        <select class="lib-modal-input" id="lmObjMonth">
          <option value="">— aucun —</option>
          ${_monthlyObjs.map(o=>`<option value="${o.id}" ${book?.linked_objective_id===o.id?'selected':''}>${esc(o.title)}</option>`).join('')}
        </select>
      </div>
      <div class="lib-modal-field">
        <label class="lib-modal-label">Lié à l’objectif de l’année</label>
        <select class="lib-modal-input" id="lmObjYear">
          <option value="">— aucun —</option>
          ${_yearlyObjs.map(o=>`<option value="${o.id}" ${book?.linked_yearly_id===o.id?'selected':''}>${esc(o.title)}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="lib-modal-field">
      <label class="lib-modal-label">Notes</label>
      <textarea class="lib-modal-input" id="lmNotes" style="min-height:60px;resize:vertical">${esc(book?.personal_notes||'')}</textarea>
    </div>
    <div class="lib-modal-actions">
      ${isEdit ? '<button class="lib-modal-delete" id="lmDel">Supprimer</button>' : ''}
      <button class="lib-modal-cancel" id="lmCancel">Annuler</button>
      <button class="lib-modal-save" id="lmSave">Enregistrer</button>
    </div>
  </div>`;
  document.body.appendChild(ov);

  const priorityBtns = ov.querySelectorAll('.lib-priority-btn');
  priorityBtns.forEach(btn => btn.addEventListener('click', () => {
    selectedPriority = parseInt(btn.dataset.val);
    priorityBtns.forEach(b => b.classList.toggle('sel', parseInt(b.dataset.val) === selectedPriority));
  }));
  document.getElementById('lmCancel').addEventListener('click', () => ov.remove());
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  if (isEdit) {
    document.getElementById('lmDel').addEventListener('click', async () => {
      if (!confirm('Supprimer ce livre ?')) return;
      await LibData.deleteBook(book.id); ov.remove(); loadQueue();
    });
  }
  document.getElementById('lmSave').addEventListener('click', async () => {
    const title = document.getElementById('lmTitle').value.trim();
    if (!title) { document.getElementById('lmTitle').focus(); return; }
    const tagsRaw = document.getElementById('lmTags').value.trim();
    const tags = tagsRaw ? tagsRaw.split(',').map(t=>t.trim()).filter(Boolean) : [];
    const fields = {
      title,
      author:    document.getElementById('lmAuthor').value.trim() || null,
      category:  document.getElementById('lmCat').value    || null,
      difficulty:document.getElementById('lmDiff').value   || null,
      pages:     parseInt(document.getElementById('lmPages').value) || null,
      estimated_hours: parseFloat(document.getElementById('lmHours').value) || null,
      priority: selectedPriority,
      tags,
      personal_notes: document.getElementById('lmNotes').value.trim() || null,
      linked_objective_id: document.getElementById('lmObjMonth').value || null,
      linked_yearly_id:    document.getElementById('lmObjYear').value  || null,
    };
    if (isEdit) await LibData.updateBook(book.id, fields);
    else        await LibData.addBook(fields);
    ov.remove();
    loadQueue();
  });
  setTimeout(() => document.getElementById('lmTitle').focus(), 50);
}

// ── BOOK DETAIL MODAL ──────────────────────────────────────────────────────
async function openDetailModal(bookId) {
  const detail = await LibData.loadBookDetail(bookId);
  const ov = document.createElement('div');
  ov.className = 'lib-detail-overlay';
  ov.innerHTML = `<div class="lib-detail-modal">
    <div class="lib-detail-header">
      <button class="lib-detail-close" id="detClose">×</button>
      <div class="lib-detail-title">${esc(detail.title)}</div>
      <div class="lib-detail-author">${esc(detail.author||'')}</div>
      <div class="lib-detail-tabs">
        <button class="lib-detail-tab active" data-dtab="info">INFO</button>
        <button class="lib-detail-tab" data-dtab="notes">NOTES (${detail.notes.length})</button>
      </div>
    </div>
    <div class="lib-detail-body" id="detBody">
      <div data-dtab-panel="info">
        <div class="lib-detail-meta-grid">
          ${detail.category  ? `<div class="lib-detail-meta-item"><div class="lib-detail-meta-label">Catégorie</div><div class="lib-detail-meta-val">${esc(detail.category)}</div></div>` : ''}
          ${detail.pages     ? `<div class="lib-detail-meta-item"><div class="lib-detail-meta-label">Pages</div><div class="lib-detail-meta-val">${detail.pages}</div></div>` : ''}
          ${detail.difficulty? `<div class="lib-detail-meta-item"><div class="lib-detail-meta-label">Difficulté</div><div class="lib-detail-meta-val">${DIFF_LABELS[detail.difficulty]||detail.difficulty}</div></div>` : ''}
          ${detail.rating    ? `<div class="lib-detail-meta-item"><div class="lib-detail-meta-label">Note</div><div class="lib-detail-meta-val">${stars(detail.rating)}</div></div>` : ''}
          ${detail.started_at  ? `<div class="lib-detail-meta-item"><div class="lib-detail-meta-label">Started</div><div class="lib-detail-meta-val">${detail.started_at}</div></div>` : ''}
          ${detail.finished_at ? `<div class="lib-detail-meta-item"><div class="lib-detail-meta-label">Terminés</div><div class="lib-detail-meta-val">${detail.finished_at}</div></div>` : ''}
        </div>
        ${(detail.key_takeaways||[]).length ? `<div style="margin-bottom:12px"><div class="lib-detail-meta-label" style="margin-bottom:6px">Key takeaways</div>${(detail.key_takeaways||[]).map(t=>`<div style="font-size:13px;color:var(--text-secondary);margin-bottom:4px">• ${esc(t)}</div>`).join('')}</div>` : ''}
        ${detail.personal_notes ? `<div><div class="lib-detail-meta-label" style="margin-bottom:6px">Notes personnelles</div><div style="font-size:13px;color:var(--text-secondary);white-space:pre-wrap">${esc(detail.personal_notes)}</div></div>` : ''}
        ${detail.status === 'completed' ? `<button class="lib-action-btn" id="detReread" style="margin-top:16px;width:100%">Relire (remettre dans la liste)</button>` : ''}
      </div>
      <div data-dtab-panel="notes" hidden>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <span style="font-size:12px;color:var(--text-tertiary)">${detail.notes.length} note${detail.notes.length!==1?'s':''}</span>
          <button class="lib-export-btn" id="detExport">Copier toutes les notes</button>
        </div>
        <div id="detNotesList">${renderNotesList(detail.notes)}</div>
        <div class="lib-add-note-form">
          <select class="lib-note-type-sel" id="detNoteType">
            <option value="note">Note</option>
            <option value="quote">Quote</option>
            <option value="idea">Idea</option>
            <option value="summary">Summary</option>
          </select>
          <textarea id="detNoteContent" placeholder="Ajoute une note, une citation ou une idée…" style="margin-top:8px;width:100%;background:var(--bg-input);border:1px solid var(--border-strong);border-radius:8px;color:var(--text-primary);font-family:var(--font);font-size:13px;padding:10px 12px;outline:none;resize:vertical;min-height:72px"></textarea>
          <div class="lib-note-add-row">
            <button class="lib-note-save-btn" id="detNoteSave">Ajouter la note</button>
          </div>
        </div>
      </div>
    </div>
  </div>`;
  document.body.appendChild(ov);

  // Tab switching inside detail modal
  ov.querySelectorAll('.lib-detail-tab').forEach(tab => tab.addEventListener('click', () => {
    window.haptic && window.haptic('light');
    ov.querySelectorAll('.lib-detail-tab').forEach(t => t.classList.toggle('active', t === tab));
    ov.querySelectorAll('[data-dtab-panel]').forEach(p => { p.hidden = p.dataset.dtabPanel !== tab.dataset.dtab; });
  }));

  document.getElementById('detClose').addEventListener('click', () => ov.remove());
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });

  if (detail.status === 'completed') {
    document.getElementById('detReread')?.addEventListener('click', async () => {
      await LibData.updateBook(bookId, { status: 'queue' }); ov.remove(); loadCompleted();
    });
  }

  // Notes
  document.getElementById('detExport')?.addEventListener('click', () => {
    const text = detail.notes.map(n => `[${n.note_type.toUpperCase()}]\n${n.content}`).join('\n\n---\n\n');
    navigator.clipboard.writeText(text).then(() => { const btn = document.getElementById('detExport'); if (btn) { btn.textContent = 'Copied!'; setTimeout(()=>{ if(btn)btn.textContent='Copier toutes les notes'; }, 1500); } });
  });

  document.getElementById('detNoteSave')?.addEventListener('click', async () => {
    const content = document.getElementById('detNoteContent').value.trim();
    const type    = document.getElementById('detNoteType').value;
    if (!content) return;
    await LibData.addBookNote(bookId, { note_type: type, content });
    document.getElementById('detNoteContent').value = '';
    const updated = await LibData.loadBookDetail(bookId);
    detail.notes = updated.notes;
    document.getElementById('detNotesList').innerHTML = renderNotesList(detail.notes);
    attachNoteDeleteHandlers(ov, bookId, detail);
  });
  attachNoteDeleteHandlers(ov, bookId, detail);
}

function renderNotesList(notes) {
  if (!notes.length) return '<div style="color:var(--text-tertiary);font-size:12px;padding:8px 0">Aucune note.</div>';
  return notes.map(n => `
    <div class="lib-note-card" data-nid="${n.id}">
      <div class="lib-note-type">${NOTE_TYPE_ICONS[n.note_type]||'•'} ${n.note_type}</div>
      <div class="lib-note-content">${esc(n.content)}</div>
      <div class="lib-note-meta">
        <span>${n.page ? 'p. '+n.page : ''}</span>
        <button class="lib-note-del-btn" data-nid="${n.id}">Supprimer</button>
      </div>
    </div>`).join('');
}

function attachNoteDeleteHandlers(ov, bookId, detail) {
  ov.querySelectorAll('.lib-note-del-btn').forEach(btn => btn.addEventListener('click', async () => {
    await LibData.deleteBookNote(btn.dataset.nid);
    const updated = await LibData.loadBookDetail(bookId);
    detail.notes = updated.notes;
    const listEl = document.getElementById('detNotesList');
    if (listEl) listEl.innerHTML = renderNotesList(detail.notes);
  }));
}

// ── Search + filter events ─────────────────────────────────────────────────
document.getElementById('libAddBtn').addEventListener('click', () => openBookModal());
document.getElementById('libFab').addEventListener('click', () => { window.haptic && window.haptic('light'); openBookModal(); });
document.getElementById('libSearch').addEventListener('input', debounce(loadQueue, 300));
document.getElementById('libFilterCat').addEventListener('change', loadQueue);
document.getElementById('libSortBy').addEventListener('change', loadQueue);

function debounce(fn, ms) {
  let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

// ── Boot ───────────────────────────────────────────────────────────────────
const savedTab = localStorage.getItem('library:active_tab') || 'queue';
switchLibTab(savedTab);
