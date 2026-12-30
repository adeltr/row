// index.html — script de la page (extrait du HTML)
import { requireAuth } from '../auth.js';
import { initUserMenu } from '../user-menu.js';
import * as GoalsData from '../goals-data.js';
import * as ObjData from '../objectives-data.js';
import * as HabitsData from '../habits-data.js';
import * as LibData from '../library-data.js';
import * as TZ from '../tz.js';
import { supabase } from '../supabase.js';
import { mountTodayCard } from '../today-card.js';
import { readCache, writeCache } from '../local-cache.js';

// ── Boot ──────────────────────────────────────────────────────
const user = await requireAuth();
initUserMenu();

// ── Goals sub-tab system ──────────────────────────────────────
function switchGoalsTab(name, animate = false) {
  localStorage.setItem('goals:active_tab', name);
  document.querySelectorAll('.goals-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  // Mois et Agenda montrent directement leur contenu
  const dayRing = document.querySelector('.day-ring-wrap');
  if (dayRing) dayRing.hidden = (name !== 'routine');
  ['todayCard', 'rtQuick'].forEach(id => { document.getElementById(id).hidden = (name !== 'routine'); });
  document.querySelector('.ticker-row').hidden = (name !== 'routine');
  document.querySelectorAll('[data-goals-panel]').forEach(p => {
    if (p.dataset.goalsPanel === name) {
      p.removeAttribute('hidden');
      if (animate) {
        p.classList.remove('tab-slide-in');
        void p.offsetWidth; // force reflow
        p.classList.add('tab-slide-in');
        setTimeout(() => p.classList.remove('tab-slide-in'), 300);
      }
    } else {
      p.setAttribute('hidden', '');
    }
  });
}
document.querySelectorAll('.goals-tab').forEach(btn => btn.addEventListener('click', () => {
  if (typeof window.haptic === 'function') window.haptic('light');
  switchGoalsTab(btn.dataset.tab, true);
}));
switchGoalsTab(localStorage.getItem('goals:active_tab') || 'routine', false);

// ── Constants ─────────────────────────────────────────────────
const ANTHROPIC_API_KEY = '';

  const WAKE_HOUR  = 8;
  const SLEEP_HOUR = 24;
  const _now = new Date();
  const currentYear  = TZ.nowParts().year;
  const currentMonth = TZ.nowParts().month;

  // ── Date helpers ─────────────────────────────────────────────
  function pad2(n) { return String(n).padStart(2, '0'); }
  // Toutes les dates « jour » sont calculées dans le fuseau America/Toronto
  function dateToKey(d) { return TZ.dateStr(d); }
  function getActiveDateString() {
    const today = TZ.todayStr();
    return TZ.nowParts().hour < 6 ? TZ.addDays(today, -1) : today;
  }
  function getTomorrowDateString() {
    return TZ.addDays(TZ.todayStr(), 1);
  }
  function formatDate(yyyy_mm_dd) {
    const parts = yyyy_mm_dd.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const wk = ['dim.','lun.','mar.','mer.','jeu.','ven.','sam.'][d.getDay()];
    const mo = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'][d.getMonth()];
    return wk + ' ' + d.getDate() + ' ' + mo;
  }
  function formatDateShort(yyyy_mm_dd) {
    const parts = yyyy_mm_dd.split('-').map(Number);
    const mo = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'][parts[1] - 1];
    return parts[2] + ' ' + mo;
  }
  function esc(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  const todayDateStr = getActiveDateString();

  // ── Rollover ──────────────────────────────────────────────────
  async function rollover() {
    const sessionKey = 'row_rolled_' + todayDateStr;
    if (sessionStorage.getItem(sessionKey)) return;
    sessionStorage.setItem(sessionKey, '1');
    const todayGoals = await GoalsData.loadGoals(todayDateStr);
    const texts = new Set(todayGoals.map(g => g.text));
    const oldUndone = await GoalsData.loadGoalsBefore(todayDateStr);
    if (!oldUndone.length) return;
    let pos = todayGoals.length;
    for (const g of oldUndone) {
      if (g.text && !texts.has(g.text)) {
        await GoalsData.addGoal(todayDateStr, g.text, pos++);
        texts.add(g.text);
      }
      await GoalsData.deleteGoal(g.id);
    }
  }

  // ── Streak ────────────────────────────────────────────────────
  async function processStreak() {
    const s = await GoalsData.loadStreak();
    const { data } = await supabase
      .from('goals').select('date, done').lt('date', todayDateStr).order('date');
    const byDate = {};
    (data || []).forEach(g => { if (!byDate[g.date]) byDate[g.date] = []; byDate[g.date].push(g); });
    const dates = Object.keys(byDate).sort();
    for (const d of dates) {
      if (s.lastProcessedDate && d <= s.lastProcessedDate) continue;
      const goals = byDate[d];
      if (!goals.length) continue;
      if (goals.every(g => g.done)) s.count += 1;
      else s.count = 0;
      s.lastProcessedDate = d;
    }
    await GoalsData.saveStreak(s.count, s.lastProcessedDate);
    return s;
  }

  // ── Topbar ────────────────────────────────────────────────────
  function updateTopbarGoals(goals) {
    const done = goals.filter(g => g.done).length;
    const total = goals.length;
    window.__rowProgress = window.__rowProgress || {};
    window.__rowProgress.goals = { done, total };
    window.dispatchEvent(new CustomEvent('rowprogress'));
  }

  // ── Goal Ticker ───────────────────────────────────────────────
  const tickerStage = document.getElementById('goalTickerStage');
  const tickerMeta  = document.getElementById('goalTickerMeta');
  let cycleIdx = 0;
  let tickerTimer = null;
  let currentTodayGoals = [];

  function buildTickerItems() {
    const goals = currentTodayGoals;
    const total = goals.length;
    const done  = goals.filter(g => g.done).length;
    if (total === 0) return { items: [{ status: 'empty',   text: 'Aucun objectif aujourd’hui. Ajoute-en un.' }], done, total };
    if (done === total) return { items: [{ status: 'done', text: '✓ Tout est fait. Belle journée.' }], done, total };
    const items = goals.filter(g => !g.done).map(g => ({ status: 'pending', text: g.text }));
    return { items, done, total };
  }

  function statusGlyph(status) {
    if (status === 'done') return '✓';
    if (status === 'pending') return '○';
    return '·';
  }

  let firstTick = true;
  function tick() {
    const { items, done, total } = buildTickerItems();
    if (cycleIdx >= items.length) cycleIdx = 0;
    const item = items[cycleIdx];
    cycleIdx = (cycleIdx + 1) % items.length;

    const oldRow = tickerStage.querySelector('.goal-ticker-row');
    const newRow = document.createElement('div');
    newRow.className = 'goal-ticker-row';
    const status = document.createElement('span');
    status.className = 'goal-ticker-status';
    status.setAttribute('data-status', item.status);
    status.textContent = statusGlyph(item.status);
    const text = document.createElement('span');
    text.className = 'goal-ticker-text';
    text.textContent = item.text;
    newRow.appendChild(status);
    newRow.appendChild(text);

    if (oldRow && !firstTick) {
      oldRow.classList.add('is-leaving');
      setTimeout(() => oldRow.remove(), 460);
      newRow.classList.add('is-entering');
    } else if (oldRow) {
      oldRow.remove();
    }
    tickerStage.appendChild(newRow);
    firstTick = false;

    tickerMeta.textContent = done + '/' + total;
  }

  function startTicker() {
    tick();
    if (tickerTimer) clearInterval(tickerTimer);
    tickerTimer = setInterval(tick, 5000);
  }

  // ticker refreshes when loadToday() updates currentTodayGoals

  // ---------- Day Ring ----------
  const PALETTE = [
    [0,    [255, 216, 158]],
    [12.5, [255, 205, 121]],
    [25,   [255, 227, 143]],
    [37.5, [255, 183, 106]],
    [50,   [255, 149,  89]],
    [62.5, [243, 111,  79]],
    [75,   [226,  93, 122]],
    [87.5, [123,  91, 176]],
    [100,  [ 47,  58, 102]]
  ];
  function lerp(a, b, t) { return a + (b - a) * t; }
  function paletteAt(p) {
    if (p <= PALETTE[0][0]) return PALETTE[0][1];
    if (p >= PALETTE[PALETTE.length - 1][0]) return PALETTE[PALETTE.length - 1][1];
    for (let i = 0; i < PALETTE.length - 1; i++) {
      const [p0, c0] = PALETTE[i];
      const [p1, c1] = PALETTE[i + 1];
      if (p >= p0 && p <= p1) {
        const t = (p - p0) / (p1 - p0);
        return [lerp(c0[0], c1[0], t), lerp(c0[1], c1[1], t), lerp(c0[2], c1[2], t)];
      }
    }
    return [255,255,255];
  }
  function rgb(c) { return 'rgb(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ')'; }

  function formatClock(d) {
    let h = d.getHours();
    const m = d.getMinutes();
    return h + ' h ' + pad2(m);
  }
  function formatRemaining(totalMin) {
    const h = Math.floor(totalMin / 60);
    const m = Math.floor(totalMin % 60);
    return h + ' h ' + pad2(m);
  }

  const C = 2 * Math.PI * 52;
  const fillEl = document.getElementById('dayRingFill');
  fillEl.setAttribute('stroke-dasharray', C);
  fillEl.setAttribute('stroke-dashoffset', C);

  function updateDayRing() {
    const now = TZ.nowLocal();
    const hours = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
    const percentEl   = document.getElementById('dayRingPercent');
    const phaseEl     = document.getElementById('dayRingPhase');
    const clockEl     = document.getElementById('dayRingClock');
    const statusEl    = document.getElementById('dayRingStatus');
    const remainingEl = document.getElementById('dayRingRemaining');

    clockEl.textContent = formatClock(now);

    if (hours < WAKE_HOUR) {
      fillEl.setAttribute('stroke-dashoffset', C);
      fillEl.style.stroke = getComputedStyle(document.documentElement).getPropertyValue('--text-tertiary').trim();
      percentEl.textContent = '—';
      phaseEl.textContent   = 'Sommeil';
      statusEl.textContent  = 'Nuit en cours';
      const minsUntil = (WAKE_HOUR - hours) * 60;
      remainingEl.textContent = formatRemaining(minsUntil) + ' avant le réveil';
      return;
    }

    if (hours >= SLEEP_HOUR) {
      fillEl.setAttribute('stroke-dashoffset', 0);
      fillEl.style.stroke = getComputedStyle(document.documentElement).getPropertyValue('--danger').trim();
      percentEl.textContent = '100%';
      phaseEl.textContent   = 'Trop tard';
      statusEl.textContent  = 'Heure de dormir dépassée';
      remainingEl.textContent = 'Au lit !';
      return;
    }

    const span = SLEEP_HOUR - WAKE_HOUR;
    const percent = (hours - WAKE_HOUR) / span * 100;
    fillEl.setAttribute('stroke-dashoffset', C * (1 - percent / 100));
    fillEl.style.stroke = rgb(paletteAt(percent));
    percentEl.textContent = Math.floor(percent) + '%';

    let phase, status;
    if (hours < 11.5)    { phase = 'Matin';      status = 'Matin — nouveau départ'; }
    else if (hours < 14) { phase = 'Midi';       status = 'Midi — garde le rythme'; }
    else if (hours < 18) { phase = 'Après-midi'; status = 'Après-midi — pousse fort'; }
    else if (hours < 22) { phase = 'Soirée';     status = 'Soirée — termine bien'; }
    else                 { phase = 'Coucher';    status = 'Bientôt l’heure de dormir'; }
    phaseEl.textContent  = phase;
    statusEl.textContent = status;

    const minsLeft = (SLEEP_HOUR - hours) * 60;
    remainingEl.textContent = formatRemaining(minsLeft) + ' avant le coucher';
  }

  // ── Row building ──────────────────────────────────────────────

  function makeInlineEdit(textEl, goal, dateStr, reload) {
    textEl.addEventListener('click', () => {
      if (textEl.getAttribute('contenteditable') === 'true') return;
      const original = textEl.textContent;
      textEl.setAttribute('contenteditable', 'true');
      textEl.focus();
      const range = document.createRange();
      range.selectNodeContents(textEl);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(range);
      async function commit() {
        const next = textEl.textContent.trim();
        textEl.removeAttribute('contenteditable');
        if (next && next !== original) {
          await GoalsData.updateGoal(goal.id, { text: next });
          reload();
        } else {
          textEl.textContent = original;
        }
      }
      function cancel() { textEl.removeAttribute('contenteditable'); textEl.textContent = original; }
      textEl.addEventListener('blur', commit, { once: true });
      textEl.addEventListener('keydown', function onKey(e) {
        if (e.key === 'Enter') { e.preventDefault(); textEl.removeEventListener('keydown', onKey); textEl.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); textEl.removeEventListener('keydown', onKey); cancel(); }
      });
    });
  }

  function wireDragReorder(row, dateStr, reload) {
    row.setAttribute('draggable', 'true');
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', row.dataset.idx);
    });
    row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('is-drag-over'); });
    row.addEventListener('dragleave', () => row.classList.remove('is-drag-over'));
    row.addEventListener('drop', async (e) => {
      e.preventDefault();
      row.classList.remove('is-drag-over');
      const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
      const to   = parseInt(row.dataset.idx, 10);
      if (isNaN(from) || isNaN(to) || from === to) return;
      const goals = await GoalsData.loadGoals(dateStr);
      const [moved] = goals.splice(from, 1);
      goals.splice(to, 0, moved);
      await Promise.all(goals.map((g, i) => GoalsData.updateGoal(g.id, { position: i })));
      reload();
    });
  }

  function buildGoalRow(goal, idx, dateStr, readOnly, reload) {
    const li = document.createElement('li');
    li.className = 'gm-row';
    li.dataset.idx = String(idx);
    if (goal.done) li.classList.add('gm-row-done');
    if (goal.queued) li.classList.add('gm-row-queued');

    const handle = document.createElement('span');
    handle.className = 'gm-handle';
    handle.textContent = '⋮⋮';
    li.appendChild(handle);

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'gm-check';
    cb.checked = !!goal.done;
    if (readOnly) { cb.disabled = true; cb.title = 'Activates at 6 AM tomorrow'; }
    cb.addEventListener('change', async () => {
      await GoalsData.updateGoal(goal.id, {
        done: cb.checked,
        done_at: cb.checked ? new Date().toISOString() : null
      });
      reload();
    });
    li.appendChild(cb);

    const text = document.createElement('span');
    text.className = 'gm-text';
    text.textContent = goal.text;
    li.appendChild(text);
    makeInlineEdit(text, goal, dateStr, reload);

    const queueBtn = document.createElement('button');
    queueBtn.type = 'button';
    queueBtn.className = 'gm-queue-btn' + (goal.queued ? ' gm-queue-active' : '');
    queueBtn.textContent = '⚡';
    queueBtn.title = 'Garder pour la plage de travail';
    if (readOnly) queueBtn.disabled = true;
    queueBtn.addEventListener('click', async () => {
      await GoalsData.updateGoal(goal.id, { queued: !goal.queued });
      li.classList.add('is-queue-flashing');
      setTimeout(reload, 480);
    });
    li.appendChild(queueBtn);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'goal-delete';
    del.setAttribute('aria-label', 'Delete goal');
    del.textContent = '×';
    del.addEventListener('click', async () => {
      await GoalsData.deleteGoal(goal.id);
      reload();
    });
    li.appendChild(del);

    wireDragReorder(li, dateStr, reload);
    return li;
  }

  // ── Renderers ─────────────────────────────────────────────────

  function renderTodayHeader(goals) {
    const total = goals.length;
    const done  = goals.filter(g => g.done).length;
    document.getElementById('gmProgressNum').textContent   = done;
    document.getElementById('gmProgressTotal').textContent = '/ ' + total;
    const label = document.getElementById('gmProgressLabel');
    if (total === 0)         label.textContent = 'aucun objectif';
    else if (done === total) label.textContent = 'tout est fait';
    else                     label.textContent = 'complete';
    document.getElementById('todayLabel').textContent = 'Aujourd’hui · ' + formatDate(todayDateStr);
    const bar = document.getElementById('gmBar');
    bar.innerHTML = '';
    goals.forEach(g => {
      const seg = document.createElement('div');
      seg.className = 'gm-bar-seg' + (g.done ? ' gm-bar-seg-done' : '');
      bar.appendChild(seg);
    });
    document.getElementById('gmCardToday').classList.toggle('gm-all-done', total > 0 && done === total);
    document.getElementById('gmPushBtn').style.display = (total > 0 && done < total) ? 'block' : 'none';
  }

  async function renderStreak() {
    const s = await GoalsData.loadStreak();
    document.getElementById('gmStreakNum').textContent = s.count;
    document.getElementById('gmStreak').classList.toggle('gm-streak-active', s.count > 0);
  }

  function renderListInto(goals, listEl, emptyEl, dateStr, readOnly, onReload) {
    listEl.innerHTML = '';
    emptyEl.style.display = goals.length === 0 ? 'block' : 'none';
    const visible = goals.length > 5 ? goals.slice(0, 5) : goals;
    visible.forEach((g, i) => listEl.appendChild(buildGoalRow(g, i, dateStr, readOnly, onReload)));
    if (goals.length > 5) {
      let expanded = false;
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'gm-show-toggle';
      const updateLabel = () => {
        toggle.textContent = expanded ? 'Show less ▴' : ('Show ' + (goals.length - 5) + ' more ▾');
      };
      updateLabel();
      toggle.addEventListener('click', () => {
        expanded = !expanded;
        if (expanded) {
          goals.slice(5).forEach((g, i) => {
            const row = buildGoalRow(g, i + 5, dateStr, readOnly, onReload);
            listEl.insertBefore(row, toggle);
          });
        } else {
          Array.from(listEl.querySelectorAll('.gm-row')).slice(5).forEach(r => r.remove());
        }
        updateLabel();
      });
      listEl.appendChild(toggle);
    }
  }

  async function loadToday() {
    const goals = await GoalsData.loadGoals(todayDateStr);
    currentTodayGoals = goals;
    renderListInto(goals, document.getElementById('goalList'), document.getElementById('emptyState'), todayDateStr, false, loadToday);
    renderTodayHeader(goals);
    updateTopbarGoals(goals);
    cycleIdx = 0; tick();
    // refresh objective progress when todos change
    loadObjectives();
  }

  // ── Push remaining ────────────────────────────────────────────
  document.getElementById('gmPushBtn').addEventListener('click', async () => {
    const today = await GoalsData.loadGoals(todayDateStr);
    const remaining = today.filter(g => !g.done);
    if (!remaining.length) return;
    if (!confirm('Move ' + remaining.length + ' unchecked goal' + (remaining.length === 1 ? '' : 's') + ' to tomorrow?')) return;
    const tomorrowStr = getTomorrowDateString();
    const tomorrow = await GoalsData.loadGoals(tomorrowStr);
    const seen = new Set(tomorrow.map(g => g.text));
    let pos = tomorrow.length;
    for (const g of remaining) {
      if (!seen.has(g.text)) { await GoalsData.addGoal(tomorrowStr, g.text, pos++); seen.add(g.text); }
      await GoalsData.deleteGoal(g.id);
    }
    loadToday();
  });

  // ── Add + Polish ──────────────────────────────────────────────
  function showStatus(el, message, isError) {
    el.textContent = message;
    el.classList.toggle('gm-status-error', !!isError);
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.textContent = ''; el.classList.remove('gm-status-error'); }, 3500);
  }

  async function polishOne(text) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-5',
        max_tokens: 1000,
        messages: [{
          role: 'user',
          content:
            'Rewrite this single goal so it is concrete, action-oriented, and under 60 characters. ' +
            'Return ONLY a JSON array with exactly one string, no preamble, no code fences.\n\nGoal: ' + text
        }]
      })
    });
    const data = await res.json();
    const content = (data && data.content && data.content[0] && data.content[0].text) || '';
    const arr = JSON.parse(content);
    if (!Array.isArray(arr) || arr.length < 1 || typeof arr[0] !== 'string') throw new Error('bad response');
    return arr[0].trim();
  }

  function makeAddHandlers(inputEl, addBtn, polishBtn, dateStr, statusEl, reload) {
    async function plainAdd(text) {
      const goals = await GoalsData.loadGoals(dateStr);
      const monthlyEl = document.getElementById('gmLinkMonthly');
      const yearlyEl  = document.getElementById('gmLinkYearly');
      const extras = {
        linked_monthly_id: (monthlyEl && monthlyEl.value) || null,
        linked_yearly_id:  (yearlyEl  && yearlyEl.value)  || null,
      };
      await GoalsData.addGoal(dateStr, text, goals.length, extras);
      if (monthlyEl) monthlyEl.value = '';
      if (yearlyEl)  yearlyEl.value  = '';
      inputEl.value = '';
      reload();
    }
    addBtn.addEventListener('click', () => { const text = inputEl.value.trim(); if (!text) return; plainAdd(text); });
    inputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addBtn.click(); } });
    polishBtn.addEventListener('click', async () => {
      const text = inputEl.value.trim();
      if (!text) return;
      if (!ANTHROPIC_API_KEY) { plainAdd(text); showStatus(statusEl, 'Polish needs an Anthropic API key — added as-typed.', false); return; }
      polishBtn.disabled = true;
      try { const polished = await polishOne(text); plainAdd(polished); }
      catch (e) { plainAdd(text); showStatus(statusEl, 'Polish failed — added as-typed.', true); }
      finally { polishBtn.disabled = false; }
    });
  }

  makeAddHandlers(document.getElementById('goalInput'), document.getElementById('goalAddBtn'), document.getElementById('goalPolishBtn'), todayDateStr, document.getElementById('polishStatus'), loadToday);

  // ── Link toggle ───────────────────────────────────────────────
  document.getElementById('gmLinkToggle').addEventListener('click', () => {
    const panel = document.getElementById('gmLinkPanel');
    const btn   = document.getElementById('gmLinkToggle');
    const open  = panel.classList.toggle('open');
    btn.textContent = (open ? '▾' : '▸') + ' Link to objective';
  });

  // État des objectifs — déclaré avant le boot (loadToday → loadObjectives)
  let _monthlyObjs = [];
  let _yearlyObjs  = [];
  let _monthlyLinked = {}; // { id: [goal,...] }
  let _yearlyLinked  = {}; // { id: [goal,...] }
  let _monthlyBooks  = {}; // { id: [book,...] }
  let _yearlyBooks   = {}; // { id: [book,...] }

  // État de la routine — déclaré AVANT le boot et les abonnements realtime.
  // Avant : la grille n'était chargée qu'à la toute fin du boot, un seul essai,
  // et un callback realtime reçu pendant le boot pouvait toucher ces variables
  // encore en « zone morte » (ReferenceError). En cas d'échec du 1er chargement,
  // rien ne s'affichait jusqu'au clic sur « Load more » (2e chargement).
  let _habits        = [];
  let _habitLogs     = {}; // 'habitId:date' → log
  let _dayNotes      = {}; // date → note
  let _activeChallenges = [];
  let _rtLoadedDays  = 10;
  let _rtDays        = [];
  let _rtReqId       = 0;
  let _rtSettled     = false; // 1er chargement terminé
  let _rqDay         = null;  // jour affiché dans la liste à cocher
  let _rqEdit        = false; // mode « Modifier mes habitudes »
  const _rtPending   = {};    // 'habitId:date' → état coché ici, pas encore confirmé par Supabase
  const _rtChain     = {};    // une seule écriture à la fois par case

  // ── Realtime ──────────────────────────────────────────────────
  GoalsData.subscribeGoals(() => { loadToday(); });
  ObjData.subscribeMonthlyObjectives(() => { loadObjectives(); });
  ObjData.subscribeYearlyObjectives(() => { loadObjectives(); });
  HabitsData.subscribeHabits(() => { loadRoutineTracker(); });
  HabitsData.subscribeChallenges(() => { loadRoutineTracker(); });


  // ── Objectives ────────────────────────────────────────────────


  async function loadObjectives() {
    [_monthlyObjs, _yearlyObjs] = await Promise.all([
      ObjData.loadMonthlyObjectives(currentYear, currentMonth),
      ObjData.loadYearlyObjectives(currentYear),
    ]);
    const autoMonthly = _monthlyObjs.filter(o => o.progress_mode === 'auto');
    const autoYearly  = _yearlyObjs.filter(o => o.progress_mode === 'auto');
    _monthlyLinked = {};
    _yearlyLinked  = {};
    _monthlyBooks  = {};
    _yearlyBooks   = {};
    await Promise.all([
      ...autoMonthly.map(async o => { _monthlyLinked[o.id] = await ObjData.loadGoalsForMonthlyObjective(o.id); }),
      ...autoYearly.map( async o => { _yearlyLinked[o.id]  = await ObjData.loadGoalsForYearlyObjective(o.id);  }),
      ..._monthlyObjs.map(async o => { try { _monthlyBooks[o.id] = await LibData.loadBooksForObjective(o.id, 'month'); } catch { _monthlyBooks[o.id] = []; } }),
      ..._yearlyObjs.map( async o => { try { _yearlyBooks[o.id]  = await LibData.loadBooksForObjective(o.id, 'year');  } catch { _yearlyBooks[o.id]  = []; } }),
    ]);
    populateObjectiveSelects();
    renderObjectives();
  }

  function populateObjectiveSelects() {
    const mSel = document.getElementById('gmLinkMonthly');
    const ySel = document.getElementById('gmLinkYearly');
    const mVal = mSel.value, yVal = ySel.value;
    mSel.innerHTML = '<option value="">— aucun —</option>' +
      _monthlyObjs.filter(o => o.status === 'Active').map(o => `<option value="${o.id}">${esc(o.title)}</option>`).join('');
    ySel.innerHTML = '<option value="">— aucun —</option>' +
      _yearlyObjs.filter(o => o.status === 'Active').map(o => `<option value="${o.id}">${esc(o.title)}</option>`).join('');
    mSel.value = mVal; ySel.value = yVal;
  }

  function computeObjProgress(obj, linked) {
    if (obj.progress_mode === 'manual') return obj.manual_progress || 0;
    const goals = linked || [];
    if (!goals.length) return 0;
    return Math.round(goals.filter(g => g.done).length / goals.length * 100);
  }

  function renderObjectives() {
    renderObjList('month');
    renderObjList('year');
  }

  function renderObjList(which) {
    const listEl = document.getElementById(which === 'month' ? 'objMonthList' : 'objYearList');
    const objs   = which === 'month' ? _monthlyObjs : _yearlyObjs;
    listEl.innerHTML = '';
    if (!objs.length) {
      listEl.innerHTML = '<div class="empty-state">Aucun objectif. Ajoute le premier ci-dessus.</div>';
      return;
    }
    objs.forEach(obj => listEl.appendChild(buildObjCard(obj, which)));
  }

  function buildObjCard(obj, which) {
    const linked = which === 'month' ? (_monthlyLinked[obj.id] || []) : (_yearlyLinked[obj.id] || []);
    const books  = (which === 'month' ? _monthlyBooks : _yearlyBooks)[obj.id] || [];
    const pct    = computeObjProgress(obj, linked);
    const isDone = obj.status === 'Completed';

    const card = document.createElement('div');
    card.className = 'obj-card' + (isDone ? ' obj-done' : '');

    const hd = document.createElement('div');
    hd.className = 'obj-card-hd';

    const main = document.createElement('div');
    main.className = 'obj-card-main';
    main.innerHTML =
      `<div class="obj-title">${esc(obj.title)}${isDone ? '<span class="obj-done-badge">✓</span>' : ''}</div>` +
      `<div class="obj-meta">${obj.category ? `<span>${esc(obj.category)}</span>` : ''}<span>${{ Active: 'En cours', Completed: 'Atteint', Abandoned: 'Abandonné' }[obj.status] || obj.status}</span>${obj.target_date ? `<span>pour le ${formatDateShort(obj.target_date)}</span>` : ''}</div>` +
      `<div class="obj-prog-row"><div class="obj-prog-bar-wrap"><div class="obj-prog-bar-fill" style="width:${pct}%"></div></div><div class="obj-prog-pct">${pct}%</div></div>` +
      (linked.length ? `<div class="obj-todo-count">${linked.filter(g=>g.done).length} / ${linked.length} todos completed</div>` : '') +
      (books.length ? `<div class="obj-book-badge">${books.length} book${books.length !== 1 ? 's' : ''} — ${books.slice(0,3).map(b => esc(b.title)).join(', ')}${books.length > 3 ? '…' : ''}</div>` : '');

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'obj-expand-btn';
    expandBtn.textContent = '▾';

    hd.appendChild(main);
    hd.appendChild(expandBtn);
    card.appendChild(hd);

    const children = document.createElement('div');
    children.className = 'obj-children';
    card.appendChild(children);

    const actions = document.createElement('div');
    actions.className = 'obj-card-actions';
    actions.style.display = 'none';
    const editBtn = document.createElement('button');
    editBtn.type = 'button'; editBtn.className = 'obj-action-btn'; editBtn.textContent = 'Modifier';
    editBtn.addEventListener('click', e => { e.stopPropagation(); openObjModal(obj, which); });
    const delBtn = document.createElement('button');
    delBtn.type = 'button'; delBtn.className = 'obj-action-btn danger'; delBtn.textContent = 'Supprimer';
    delBtn.addEventListener('click', async e => {
      e.stopPropagation();
      if (!confirm('Supprimer cet objectif ?')) return;
      if (which === 'month') await ObjData.deleteMonthlyObjective(obj.id);
      else await ObjData.deleteYearlyObjective(obj.id);
      loadObjectives();
    });
    actions.appendChild(editBtn); actions.appendChild(delBtn);
    card.appendChild(actions);

    let expanded = false;
    function toggle() {
      expanded = !expanded;
      expandBtn.classList.toggle('open', expanded);
      actions.style.display = expanded ? 'flex' : 'none';
      if (expanded && !children.childNodes.length) renderObjChildren(children, obj, which, linked);
      children.classList.toggle('open', expanded);
    }
    hd.addEventListener('click', toggle);
    expandBtn.addEventListener('click', e => { e.stopPropagation(); toggle(); });
    return card;
  }

  function renderObjChildren(container, obj, which, linkedGoals) {
    if (which === 'year') {
      const monthly = _monthlyObjs;
      if (!monthly.length) { container.innerHTML = '<div class="empty-state" style="font-size:12px">Aucun objectif du mois cette année.</div>'; return; }
      monthly.forEach(mo => {
        const moLinked = _monthlyLinked[mo.id] || [];
        const p = computeObjProgress(mo, moLinked);
        const row = document.createElement('div');
        row.className = 'obj-child-row';
        row.innerHTML = `<div style="flex:1"><div style="font-size:13px;color:var(--text-primary)">${esc(mo.title)}</div>
          <div class="obj-prog-row" style="margin-top:4px">
            <div class="obj-prog-bar-wrap"><div class="obj-prog-bar-fill" style="width:${p}%"></div></div>
            <div class="obj-prog-pct">${p}%</div>
          </div></div>`;
        container.appendChild(row);
      });
    } else {
      if (!linkedGoals.length) { container.innerHTML = '<div class="empty-state" style="font-size:12px">Aucune tâche liée.</div>'; return; }
      linkedGoals.forEach(g => {
        const row = document.createElement('div');
        row.className = 'obj-child-row' + (g.done ? ' done-todo' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.className = 'obj-child-check'; cb.checked = !!g.done;
        cb.addEventListener('change', async () => {
          await GoalsData.updateGoal(g.id, { done: cb.checked, done_at: cb.checked ? new Date().toISOString() : null });
          loadToday();
        });
        const txt = document.createElement('span');
        txt.style.flex = '1'; txt.textContent = g.text;
        const dt = document.createElement('span');
        dt.className = 'obj-child-date'; dt.textContent = formatDate(g.date);
        row.appendChild(cb); row.appendChild(txt); row.appendChild(dt);
        container.appendChild(row);
      });
    }
  }

  function openObjModal(existingObj, which) {
    const isNew = !existingObj;
    const bg = document.createElement('div');
    bg.className = 'obj-modal-bg';
    const now = new Date();
    const defaultTargetDate = which === 'month'
      ? `${currentYear}-${pad2(currentMonth)}-${new Date(currentYear, currentMonth, 0).getDate()}`
      : `${currentYear}-12-31`;

    bg.innerHTML = `<div class="obj-modal" role="dialog" aria-modal="true">
      <div class="obj-modal-hd">
        <span class="obj-modal-ttl">${isNew ? 'Nouvel objectif' : 'Modifier l’objectif'} ${which === 'month' ? 'du mois' : 'de l’année'}</span>
        <button class="obj-modal-x" type="button">×</button>
      </div>
      <div class="obj-field"><label class="obj-label">Titre</label>
        <input class="obj-input" id="omTitle" type="text" placeholder="Que veux-tu atteindre ?" value="${esc(existingObj?.title||'')}"></div>
      <div class="obj-field"><label class="obj-label">Description</label>
        <textarea class="obj-input obj-textarea" id="omDesc" placeholder="Détails (facultatif)…">${esc(existingObj?.description||'')}</textarea></div>
      <div class="obj-field obj-row">
        <div class="obj-half"><label class="obj-label">Catégorie</label>
          <input class="obj-input" id="omCat" type="text" placeholder="ex. Santé" value="${esc(existingObj?.category||'')}"></div>
        <div class="obj-half"><label class="obj-label">Date visée</label>
          <input class="obj-input" id="omDate" type="date" value="${existingObj?.target_date || defaultTargetDate}"></div>
      </div>
      <div class="obj-field obj-row">
        <div class="obj-half"><label class="obj-label">État</label>
          <select class="obj-input" id="omStatus">
            <option value="Active"${(!existingObj||existingObj.status==='Active')?' selected':''}>En cours</option>
            <option value="Completed"${existingObj?.status==='Completed'?' selected':''}>Terminé</option>
            <option value="Abandoned"${existingObj?.status==='Abandoned'?' selected':''}>Abandonné</option>
          </select></div>
        <div class="obj-half"><label class="obj-label">Progress mode</label>
          <select class="obj-input" id="omMode">
            <option value="auto"${(!existingObj||existingObj.progress_mode==='auto')?' selected':''}>Auto (selon les tâches)</option>
            <option value="manual"${existingObj?.progress_mode==='manual'?' selected':''}>Manual</option>
          </select></div>
      </div>
      <div class="obj-field" id="omManualWrap" style="${(existingObj?.progress_mode==='manual')?'':'display:none'}">
        <label class="obj-label">Manual progress (%)</label>
        <input class="obj-input" id="omManual" type="number" min="0" max="100" value="${existingObj?.manual_progress||0}">
      </div>
      <div class="obj-modal-actions">
        ${!isNew ? '<button class="obj-mbtn obj-mbtn-danger" id="omDel" type="button">Supprimer</button>' : ''}
        <button class="obj-mbtn obj-mbtn-sec" id="omCancel" type="button">Annuler</button>
        <button class="obj-mbtn obj-mbtn-pri" id="omSave" type="button">Enregistrer</button>
      </div>
    </div>`;

    document.body.appendChild(bg);
    document.body.classList.add('tb-no-scroll');

    bg.querySelector('#omMode').addEventListener('change', e => {
      bg.querySelector('#omManualWrap').style.display = e.target.value === 'manual' ? '' : 'none';
    });

    const close = () => { bg.remove(); document.body.classList.remove('tb-no-scroll'); };
    bg.querySelector('.obj-modal-x').addEventListener('click', close);
    bg.querySelector('#omCancel').addEventListener('click', close);
    bg.addEventListener('click', e => { if (e.target === bg) close(); });

    if (!isNew) {
      bg.querySelector('#omDel').addEventListener('click', async () => {
        if (!confirm('Supprimer cet objectif ?')) return;
        if (which === 'month') await ObjData.deleteMonthlyObjective(existingObj.id);
        else await ObjData.deleteYearlyObjective(existingObj.id);
        close(); loadObjectives();
      });
    }

    bg.querySelector('#omSave').addEventListener('click', async () => {
      const title = bg.querySelector('#omTitle').value.trim();
      if (!title) { bg.querySelector('#omTitle').focus(); return; }
      const fields = {
        title,
        description:  bg.querySelector('#omDesc').value.trim() || null,
        category:     bg.querySelector('#omCat').value.trim()  || null,
        target_date:  bg.querySelector('#omDate').value        || null,
        status:       bg.querySelector('#omStatus').value,
        progress_mode: bg.querySelector('#omMode').value,
        manual_progress: parseInt(bg.querySelector('#omManual').value, 10) || 0,
      };
      if (which === 'month') { fields.month = currentMonth; fields.year = currentYear; }
      else                   { fields.year  = currentYear; }
      const btn = bg.querySelector('#omSave');
      btn.disabled = true; btn.textContent = 'Saving…';
      if (isNew) {
        if (which === 'month') await ObjData.addMonthlyObjective(fields);
        else await ObjData.addYearlyObjective(fields);
      } else {
        if (which === 'month') await ObjData.updateMonthlyObjective(existingObj.id, fields);
        else await ObjData.updateYearlyObjective(existingObj.id, fields);
      }
      close(); loadObjectives();
    });

    bg.querySelector('#omTitle').focus();
  }

  // Objectives sub-tab toggle (DAILY / MONTHLY / THIS YEAR)
  function switchObjTab(which) {
    ['daily','month','year'].forEach(t => {
      const tabId = { daily:'objTabDaily', month:'objTabMonth', year:'objTabYear' }[t];
      const panId = { daily:'objPanelDaily', month:'objPanelMonth', year:'objPanelYear' }[t];
      document.getElementById(tabId)?.classList.toggle('active', t === which);
      document.getElementById(panId)?.classList.toggle('active', t === which);
    });
    const panId = { daily:'objPanelDaily', month:'objPanelMonth', year:'objPanelYear' }[which];
    const show = document.getElementById(panId);
    if (show) {
      show.classList.remove('tab-slide-in');
      void show.offsetWidth;
      show.classList.add('tab-slide-in');
      setTimeout(() => show.classList.remove('tab-slide-in'), 300);
    }
    if (typeof window.haptic === 'function') window.haptic('light');
  }
  document.getElementById('objTabDaily').addEventListener('click', () => switchObjTab('daily'));
  document.getElementById('objTabMonth').addEventListener('click', () => switchObjTab('month'));
  document.getElementById('objTabYear').addEventListener('click',  () => switchObjTab('year'));
  document.getElementById('objNewMonthBtn').addEventListener('click', () => openObjModal(null, 'month'));
  document.getElementById('objNewYearBtn').addEventListener('click',  () => openObjModal(null, 'year'));

  // ── Routine Tracker ───────────────────────────────────────────
  // (état déclaré avant le boot — voir plus haut)

  function getRtDays(n) {
    return TZ.lastNDays(n, TZ.todayStr());
  }

  // Dernier état connu, montré tout de suite. Non cliquable tant que Supabase
  // n'a pas répondu : on ne coche jamais à partir de données périmées.
  function showCachedRoutine() {
    const c = readCache(user.id, 'routine');
    if (!c || !c.data || c.data.day !== TZ.todayStr()) return;
    ({ habits: _habits, logs: _habitLogs, notes: _dayNotes, challenges: _activeChallenges, days: _rtDays } = c.data);
    renderRoutineTracker();
    document.getElementById('rtGrid').classList.add('is-stale');
    document.getElementById('rtQuick').classList.add('is-stale');
  }

  function rtShowLoading() {
    const grid = document.getElementById('rtGrid');
    if (grid && !grid.querySelector('.rt-hb-check')) {
      grid.style.display = 'block';
      grid.innerHTML = '<div class="rt-skel" role="status" aria-live="polite"><span class="sr-only">Chargement des habitudes…</span>' +
        '<div class="skeleton" style="height:34px;border-radius:8px;margin:6px"></div>'.repeat(4) + '</div>';
    }
  }
  function rtShowError(err) {
    document.getElementById('rtHist').open = true;
    const rq = document.getElementById('rtQuick');
    if (!rq.querySelector('.rq-row')) { rq.removeAttribute('aria-busy'); rq.innerHTML = '<div class="rq-empty"><b>Impossible de charger tes habitudes</b><button type="button" class="rq-btn" id="rqRetry">Réessayer</button></div>'; document.getElementById('rqRetry').onclick = () => loadRoutineTracker(); }
    const grid = document.getElementById('rtGrid');
    grid.style.display = 'block';
    grid.innerHTML = `<div class="rt-error" role="alert"><span>Impossible de charger la routine${err && err.message ? ' (' + esc(err.message) + ')' : ''}.</span>
      <button type="button" class="rt-retry-btn" id="rtRetryBtn">Réessayer</button></div>`;
    document.getElementById('rtRetryBtn').addEventListener('click', () => loadRoutineTracker());
  }

  async function loadRoutineTracker(_attempt = 0) {
    const req = ++_rtReqId;
    rtShowLoading();
    try {
      const habits = await HabitsData.loadHabits();
      await HabitsData.ensureCardioHabitName(habits);   // « RUN » → « RUN / CARDIO 5 km »
      const days = getRtDays(_rtLoadedDays);
      const start = days[days.length - 1];
      const end   = days[0];
      const [logs, notes, challenges] = await Promise.all([
        HabitsData.loadHabitLogs(start, end),
        HabitsData.loadDayNotes(start, end),
        HabitsData.loadActiveChallenges(),
      ]);
      if (req !== _rtReqId) return;            // un chargement plus récent a pris le relais
      _habits = habits || [];
      _rtDays = days;
      _habitLogs = {};
      (logs || []).forEach(l => { _habitLogs[l.habit_id + ':' + l.date] = l; });
      Object.assign(_habitLogs, _rtPending);   // une case cochée pendant le chargement reste cochée
      _dayNotes = {};
      (notes || []).forEach(n => { _dayNotes[n.date] = n; });
      _activeChallenges = challenges || [];
      document.getElementById('rtGrid').classList.remove('is-stale');
      document.getElementById('rtQuick').classList.remove('is-stale');
      renderRoutineTracker();
      if (_rtSettled) refreshToday();
      _rtSettled = true; // au 1er chargement la carte se remplit déjà seule
      saveRoutineCache();
    } catch (err) {
      console.error('loadRoutineTracker failed:', err);
      if (req !== _rtReqId) return;
      if (_attempt < 1) { setTimeout(() => { if (req === _rtReqId) loadRoutineTracker(_attempt + 1); }, 800); return; }
      rtShowError(err);
    }
  }

  function renderRoutineTracker() {
    renderChallengeBanner();
    renderHabitGrid();
    renderRtProgress();
    renderQuick();
  }

  // Progression du jour : X / N habitudes cochées
  function renderRtProgress() {
    const el = document.getElementById('rtProgress');
    if (!el) return;
    const active = _habits.filter(h => h.active);
    if (!active.length) { el.hidden = true; return; }
    const done = active.filter(h => (_habitLogs[h.id + ':' + todayDateStr] || {}).completed).length;
    const pct = Math.round(done / active.length * 100);
    el.hidden = false;
    el.innerHTML = `<div class="rt-progress-top"><span class="rt-progress-lbl">Aujourd’hui</span><span class="rt-progress-num"><b>${done}</b> / ${active.length} habitudes</span></div>
      <div class="rt-progress-track" role="progressbar" aria-label="Habitudes cochées aujourd’hui" aria-valuemin="0" aria-valuemax="${active.length}" aria-valuenow="${done}"><div class="rt-progress-fill" style="width:${pct}%"></div></div>`;
  }

  function renderChallengeBanner() {
    const wrap = document.getElementById('rtChallengeWrap');
    wrap.innerHTML = '';
    if (!_activeChallenges.length) return;
    const ch = _activeChallenges[0];
    const elapsed  = Math.max(0, TZ.diffDays(ch.start_date, TZ.todayStr()) + 1);
    const remaining = Math.max(0, ch.duration_days - elapsed);
    const chHabits  = _habits.filter(h => ch.habit_ids.includes(h.id));

    let streak = 0, successDays = 0;
    for (let i = elapsed - 1; i >= 0; i--) {
      const ds = TZ.addDays(ch.start_date, i);
      const allDone = chHabits.every(h => (_habitLogs[h.id+':'+ds] || {}).completed);
      if (i === elapsed - 1 || (ch.mode === 'lenient' && allDone) || (ch.mode === 'strict' && allDone)) {
        if (allDone) { streak++; successDays++; }
        else if (ch.mode === 'strict') break;
      } else {
        if (allDone) successDays++;
      }
    }
    const successRate = elapsed > 0 ? Math.round(successDays / elapsed * 100) : 0;
    const pct = Math.round(elapsed / ch.duration_days * 100);

    wrap.innerHTML = `<div class="rt-challenge">
      <div class="rt-challenge-hd">
        <div class="rt-challenge-name"><span class="rt-challenge-badge">En cours</span>${esc(ch.name)}</div>
        <button class="rt-action-btn" id="rtAbandonBtn" type="button" style="border:1px solid rgba(255,138,110,0.22);border-radius:8px;background:transparent;color:var(--danger);font-size:12px;font-weight:600;padding:5px 10px;cursor:pointer;font-family:inherit;">Abandon</button>
      </div>
      <div class="rt-challenge-stats">
        <div class="rt-cstat"><div class="rt-cstat-num">${elapsed}</div><div class="rt-cstat-lbl">Jours faits</div></div>
        <div class="rt-cstat"><div class="rt-cstat-num">${remaining}</div><div class="rt-cstat-lbl">Remaining</div></div>
        <div class="rt-cstat"><div class="rt-cstat-num">${streak}</div><div class="rt-cstat-lbl">Série</div></div>
        <div class="rt-cstat"><div class="rt-cstat-num">${successRate}%</div><div class="rt-cstat-lbl">Success</div></div>
      </div>
      <div class="rt-challenge-prog"><div class="rt-challenge-prog-fill" style="width:${pct}%"></div></div>
    </div>`;

    wrap.querySelector('#rtAbandonBtn').addEventListener('click', async () => {
      if (!confirm('Abandonner ce défi ?')) return;
      await HabitsData.updateChallenge(ch.id, { status: 'abandoned' });
      loadRoutineTracker();
    });
  }

  function renderHabitGrid() {
    const grid = document.getElementById('rtGrid');
    grid.innerHTML = '';
    const activeHabits = _habits.filter(h => h.active);
    if (!activeHabits.length) {
      grid.style.display = 'none';
      document.getElementById('rtLoadMore').style.display = 'none';
      document.getElementById('rtLoadLess').style.display = 'none';
      return;
    }
    grid.style.display = 'grid';
    // Pleine largeur ; défile seulement quand les habitudes n'y tiennent plus
    grid.style.gridTemplateColumns = `72px repeat(${activeHabits.length}, minmax(64px, 1fr)) 80px`;
    grid.style.width = '100%';
    grid.style.minWidth = 152 + activeHabits.length * 64 + 'px';

    // Header row
    const hdDate = document.createElement('div');
    hdDate.className = 'rt-hd-date'; hdDate.textContent = 'Jour';
    grid.appendChild(hdDate);

    activeHabits.forEach(h => {
      const streak = HabitsData.computeStreak(h.id, Object.values(_habitLogs), false);
      const hdH = document.createElement('div');
      hdH.className = 'rt-hd-habit';
      hdH.innerHTML = `<div class="rt-hd-habit-inner">
        <span class="rt-hd-habit-icon">${esc(h.icon||'●')}</span>
        <span class="rt-hd-habit-name">${esc(h.name)}</span>
        <span class="rt-hd-habit-streak">${streak > 0 ? streak + ' j' : ''}</span>
      </div>`;
      hdH.addEventListener('click', () => openHabitModal(h));
      grid.appendChild(hdH);
    });

    const hdPct = document.createElement('div');
    hdPct.className = 'rt-hd-day-pct'; hdPct.textContent = 'Total';
    grid.appendChild(hdPct);

    // Data rows
    _rtDays.forEach((ds, idx) => {
      const isToday = ds === todayDateStr;
      const isLast  = idx === _rtDays.length - 1;
      const rowClass = (isToday ? ' rt-row-today' : '') + (isLast ? ' rt-row-last' : '');

      const cellDate = document.createElement('div');
      cellDate.className = 'rt-cell-date' + (isToday ? ' today-lbl' : '') + rowClass.split(' rt-').slice(1).map(c=>c?' rt-'+c:'').join('');
      // just apply row class via data attribute for date cell
      cellDate.className = 'rt-cell-date' + (isToday ? ' today-lbl' : '');
      if (isToday) cellDate.classList.add('rt-row-today');
      if (isLast)  cellDate.classList.add('rt-row-last');

      const parts = ds.split('-').map(Number);
      const d = new Date(parts[0], parts[1]-1, parts[2]);
      const dayNames = ['Dim','Lun','Mar','Mer','Jeu','Ven','Sam'];
      cellDate.textContent = dayNames[d.getDay()] + ' ' + pad2(parts[2]);
      // Day note
      const note = _dayNotes[ds];
      const noteBtn = document.createElement('button');
      noteBtn.className = 'rt-note-btn' + (note ? ' has-note' : '');
      noteBtn.title = note ? note.note : 'Ajouter une note';
      noteBtn.textContent = note ? '📝' : '·';
      noteBtn.addEventListener('click', () => openDayNoteModal(ds));
      cellDate.appendChild(noteBtn);
      grid.appendChild(cellDate);

      let doneCount = 0;
      activeHabits.forEach(h => {
        const log = _habitLogs[h.id + ':' + ds];
        const completed = !!(log && log.completed);
        if (completed) doneCount++;

        const cell = document.createElement('div');
        cell.className = 'rt-cell';
        if (isToday) cell.classList.add('rt-row-today');
        if (isLast)  cell.classList.add('rt-row-last');

        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.className = 'rt-hb-check'; cb.checked = completed;
        cb.setAttribute('aria-label', `${h.name} — ${formatDateFr(ds)}`);
        const isCardio = HabitsData.isCardioHabit(h);
        cb.addEventListener('change', () => setHabit(h, ds, { completed: cb.checked }));
        cell.appendChild(cb);
        if (isCardio && completed && log && log.notes) {
          const tag = document.createElement('span');
          tag.className = 'rt-cardio-tag';
          tag.textContent = HabitsData.cardioIconFor(log.notes);
          tag.title = log.notes;
          tag.addEventListener('click', async e => {
            e.stopPropagation();
            const notes = await openCardioActivityPicker(ds, log.notes);
            if (notes !== undefined) setHabit(h, ds, { completed: true, notes: notes || null });
          });
          cell.appendChild(tag);
          cell.title = log.notes;
        }
        grid.appendChild(cell);
      });

      const pct = activeHabits.length > 0 ? Math.round(doneCount / activeHabits.length * 100) : 0;
      const pctCell = document.createElement('div');
      pctCell.className = 'rt-cell-pct';
      if (isToday) pctCell.classList.add('rt-row-today');
      if (isLast)  pctCell.classList.add('rt-row-last');
      pctCell.innerHTML = `<div class="rt-pct-bar"><div class="rt-pct-bar-fill" style="width:${pct}%"></div></div><div class="rt-pct-num">${pct}%</div>`;
      grid.appendChild(pctCell);
    });
    const wrap = grid.parentElement;
    wrap.classList.toggle('scrolls', wrap.scrollWidth > wrap.clientWidth + 1);
  }

  // ── Liste à cocher ────────────────────────────────────────────
  // Coche tout de suite à l'écran, enregistre derrière, revient en arrière si ça échoue.
  function setHabit(h, ds, fields) {
    const key = h.id + ':' + ds, before = _habitLogs[key];
    const next = { ...(before || {}), habit_id: h.id, date: ds, ...fields };
    _habitLogs[key] = _rtPending[key] = next;
    window.haptic && window.haptic(next.completed ? 'success' : 'light');
    renderRoutineTracker();
    const job = (_rtChain[key] || Promise.resolve()).then(async () => {
      try {
        await HabitsData.updateHabitLog(h.id, ds, { completed: !!next.completed, ...('notes' in fields ? { notes: fields.notes } : {}) });
        if (_rtPending[key] === next) delete _rtPending[key];
        return true;
      } catch (e) {
        console.error('setHabit', e);
        if (_rtPending[key] === next) { delete _rtPending[key]; if (before) _habitLogs[key] = before; else delete _habitLogs[key]; renderRoutineTracker(); }
        window.allinToast && window.allinToast(`« ${h.name} » non enregistré. Vérifie ta connexion.`, 'error');
        return false;
      }
    });
    _rtChain[key] = job;
    job.then(ok => { if (_rtChain[key] !== job) return; delete _rtChain[key]; if (ok && !Object.keys(_rtPending).length) { saveRoutineCache(); refreshToday(); } });
    return job;
  }
  function saveRoutineCache() {
    if (_rtLoadedDays === 10) writeCache(user.id, 'routine', { day: TZ.todayStr(), habits: _habits, logs: _habitLogs, notes: _dayNotes, challenges: _activeChallenges, days: _rtDays });
  }

  function renderQuick() {
    const box = document.getElementById('rtQuick'), list = _habits.filter(h => h.active);
    box.removeAttribute('aria-busy');
    if (!list.length) {
      box.innerHTML = `<div class="rq-empty"><b>Aucune habitude pour l’instant</b><p>Commence par une ou deux, faciles à tenir.</p><button type="button" class="rq-btn" data-new>Ajouter une habitude</button></div>`;
      return;
    }
    const days = TZ.lastNDays(7, todayDateStr).slice().reverse();
    if (!days.includes(_rqDay)) _rqDay = todayDateStr;
    const log = (h, d) => _habitLogs[h.id + ':' + d] || {}, n = d => list.filter(h => log(h, d).completed).length, done = n(_rqDay);
    const back = TZ.diffDays(_rqDay, todayDateStr), titre = back === 0 ? 'Aujourd’hui' : back === 1 ? 'Hier' : TZ.fmtFr(_rqDay, { weekday: 'long', day: 'numeric', month: 'long' });
    const all = Object.values(_habitLogs), y = box.querySelector('.rq-days')?.scrollLeft;
    box.innerHTML = `<div class="rq-days" role="group" aria-label="Jour à remplir">${days.map(d => { const p = n(d) / list.length; return `<button type="button" data-day="${d}" class="${d === _rqDay ? 'on' : ''}" aria-pressed="${d === _rqDay}" aria-label="${TZ.fmtFr(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${n(d)} sur ${list.length}"><span>${TZ.fmtFr(d, { weekday: 'short' }).replace('.', '')}</span><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17"/><circle cx="20" cy="20" r="17" class="p" pathLength="100" stroke-dasharray="${(p * 100).toFixed(1)} 100"${p ? '' : ' style="opacity:0"'}/><text x="20" y="25" text-anchor="middle">${+d.slice(8)}</text></svg></button>`; }).join('')}</div>
      <div class="rq-top"><div class="rq-tt"><h2>${titre}</h2><span>${done === list.length ? 'Tout est fait' : `${done} sur ${list.length}`}</span></div>${_rqEdit ? '' : `<button type="button" class="rq-link" data-all>${done === list.length ? 'Tout décocher' : 'Tout cocher'}</button>`}<button type="button" class="rq-link" data-edit>${_rqEdit ? 'OK' : 'Modifier'}</button></div>
      <ul class="rq-list">${list.map(h => { const l = log(h, _rqDay), c = !!l.completed, s = HabitsData.computeStreak(h.id, all, false), cardio = HabitsData.isCardioHabit(h);
        return `<li class="${c && !_rqEdit ? 'done' : ''}"><button type="button" class="rq-row" data-h="${h.id}" ${_rqEdit ? `aria-label="Modifier ${esc(h.name)}"` : `role="checkbox" aria-checked="${c}"`}><span class="rq-ic" aria-hidden="true">${esc(h.icon || '')}</span><span class="rq-n"><b>${esc(h.name)}</b>${cardio && c && l.notes ? `<small>${esc(l.notes)}</small>` : s > 1 ? `<small>${s} jours de suite</small>` : ''}</span>${_rqEdit ? '<svg class="rq-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>' : '<span class="rq-ck" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6.5 12.5l3.600 3.600 7.400-8"/></svg></span>'}</button>
          ${cardio && c && !_rqEdit ? `<div class="rq-chips" role="group" aria-label="Type d’activité">${HabitsData.CARDIO_ACTIVITIES.map(a => `<button type="button" data-act="${h.id}" data-label="${esc(a.label)}" class="${l.notes && l.notes.includes(a.label) ? 'on' : ''}">${esc(a.label)}</button>`).join('')}<button type="button" data-more="${h.id}">Préciser…</button></div>` : ''}</li>`; }).join('')}</ul>
      ${_rqEdit ? '<button type="button" class="rq-btn" data-new>Ajouter une habitude</button>' : ''}`;
    if (y != null) box.querySelector('.rq-days').scrollLeft = y;
  }
  document.getElementById('rtQuick').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || b.id === 'rqRetry') return;
    const d = b.dataset, H = id => _habits.find(h => h.id === id), ds = _rqDay;
    if (d.day) { _rqDay = d.day; window.haptic && window.haptic('light'); renderQuick(); document.querySelector(`#rtQuick [data-day="${d.day}"]`)?.focus({ preventScroll: true }); }
    else if ('edit' in d) { _rqEdit = !_rqEdit; renderQuick(); }
    else if ('new' in d) openHabitModal(null);
    else if ('all' in d) {
      const list = _habits.filter(h => h.active), full = list.every(h => (_habitLogs[h.id + ':' + ds] || {}).completed);
      list.filter(h => !!(_habitLogs[h.id + ':' + ds] || {}).completed === full).forEach(h => setHabit(h, ds, { completed: !full }));
    }
    else if (d.act) { const h = H(d.act), cur = (_habitLogs[h.id + ':' + ds] || {}).notes; setHabit(h, ds, { completed: true, notes: cur === d.label ? null : d.label }); }
    else if (d.more) { const h = H(d.more), v = await openCardioActivityPicker(ds, (_habitLogs[h.id + ':' + ds] || {}).notes); if (v !== undefined) setHabit(h, ds, { completed: true, notes: v || null }); }
    else if (d.h) {
      const h = H(d.h); if (_rqEdit) { openHabitModal(h); return; }
      setHabit(h, ds, { completed: !(_habitLogs[h.id + ':' + ds] || {}).completed });
      const row = document.querySelector(`#rtQuick [data-h="${h.id}"]`); row?.focus({ preventScroll: true }); row?.querySelector('.rq-ck')?.classList.add('ios-pop');
    }
  });
  // App restée ouverte la nuit : on repart sur le bon jour
  document.addEventListener('visibilitychange', () => { if (!document.hidden && getActiveDateString() !== todayDateStr) location.reload(); });

  // Sélecteur (optionnel) du type d'activité pour l'habitude RUN / CARDIO 5 km.
  // Résout avec : texte de l'activité, '' (sans précision) ou undefined (annulé).
  function openCardioActivityPicker(dateStr, current) {
    return new Promise(resolve => {
      const bg = document.createElement('div');
      bg.className = 'rt-modal-bg';
      const acts = HabitsData.CARDIO_ACTIVITIES;
      bg.innerHTML = `<div class="rt-modal" role="dialog" aria-modal="true">
        <div class="rt-modal-hd">
          <span class="rt-modal-ttl">RUN / CARDIO — ${formatDateFr(dateStr)}</span>
          <button class="rt-modal-x" type="button" aria-label="Fermer">×</button>
        </div>
        <div class="rt-field"><label class="rt-label">Type d'activité (optionnel)</label>
          <div class="rt-chal-habits" id="rcaOpts">
            ${acts.map(a => `<div class="rt-chal-habit-opt" data-label="${esc(a.label)}">${a.icon} ${esc(a.label)}</div>`).join('')}
          </div>
        </div>
        <div class="rt-field"><label class="rt-label">Précision</label>
          <input class="rt-input" id="rcaText" type="text" maxlength="80" placeholder="ex. Course 5,2 km · Natation 1000 m · Vélo 45 min" value="${esc(current || '')}">
        </div>
        <div class="rt-modal-actions">
          <button class="rt-mbtn rt-mbtn-sec" id="rcaSkip" type="button">Cocher sans préciser</button>
          <button class="rt-mbtn rt-mbtn-pri" id="rcaSave" type="button">Valider</button>
        </div>
      </div>`;
      document.body.appendChild(bg);
      document.body.classList.add('tb-no-scroll');
      let done = false;
      const close = (val) => { if (done) return; done = true; bg.remove(); document.body.classList.remove('tb-no-scroll'); resolve(val); };
      const input = bg.querySelector('#rcaText');
      bg.querySelectorAll('.rt-chal-habit-opt').forEach(opt => {
        if (current && current.startsWith(opt.dataset.label)) opt.classList.add('selected');
        opt.addEventListener('click', () => {
          bg.querySelectorAll('.rt-chal-habit-opt').forEach(o => o.classList.toggle('selected', o === opt));
          input.value = opt.dataset.label;
        });
      });
      bg.querySelector('.rt-modal-x').addEventListener('click', () => close(undefined));
      bg.addEventListener('click', e => { if (e.target === bg) close(undefined); });
      bg.querySelector('#rcaSkip').addEventListener('click', () => close(''));
      bg.querySelector('#rcaSave').addEventListener('click', () => close(input.value.trim()));
    });
  }
  function formatDateFr(ds) { return TZ.fmtFr(ds, { weekday: 'short', day: 'numeric', month: 'short' }); }

  function openHabitModal(existingHabit) {
    const isNew = !existingHabit;
    const bg = document.createElement('div');
    bg.className = 'rt-modal-bg';
    bg.innerHTML = `<div class="rt-modal" role="dialog" aria-modal="true">
      <div class="rt-modal-hd">
        <span class="rt-modal-ttl">${isNew ? 'Nouvelle habitude' : 'Modifier l’habitude'}</span>
        <button class="rt-modal-x" type="button">×</button>
      </div>
      <div class="rt-field"><label class="rt-label">Icône (emoji)</label>
        <input class="rt-input" id="rhIcon" type="text" maxlength="4" placeholder="🏃" value="${esc(existingHabit?.icon||'')}"></div>
      <div class="rt-field"><label class="rt-label">Nom</label>
        <input class="rt-input" id="rhName" type="text" placeholder="ex. Sport" value="${esc(existingHabit?.name||'')}"></div>
      <div class="rt-field" style="flex-direction:row;gap:10px">
        <div style="flex:1;display:flex;flex-direction:column;gap:6px"><label class="rt-label">Objectif</label>
          <input class="rt-input" id="rhTarget" type="number" min="0" placeholder="ex. 8" value="${existingHabit?.target_value||''}"></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:6px"><label class="rt-label">Unité</label>
          <input class="rt-input" id="rhUnit" type="text" placeholder="verres" value="${esc(existingHabit?.unit||'')}"></div>
      </div>
      ${!isNew ? `<div class="rt-field"><label class="rt-label">État</label>
        <select class="rt-input" id="rhActive">
          <option value="1"${existingHabit?.active?' selected':''}>En cours</option>
          <option value="0"${!existingHabit?.active?' selected':''}>Archived</option>
        </select></div>` : ''}
      <div class="rt-modal-actions">
        <button class="rt-mbtn rt-mbtn-sec" id="rhCancel" type="button">Annuler</button>
        <button class="rt-mbtn rt-mbtn-pri" id="rhSave" type="button">Enregistrer</button>
      </div>
    </div>`;
    document.body.appendChild(bg);
    document.body.classList.add('tb-no-scroll');
    const close = () => { bg.remove(); document.body.classList.remove('tb-no-scroll'); };
    bg.querySelector('.rt-modal-x').addEventListener('click', close);
    bg.querySelector('#rhCancel').addEventListener('click', close);
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    bg.querySelector('#rhSave').addEventListener('click', async () => {
      const name = bg.querySelector('#rhName').value.trim();
      if (!name) { bg.querySelector('#rhName').focus(); return; }
      const fields = {
        name,
        icon:         bg.querySelector('#rhIcon').value.trim()   || null,
        target_value: parseFloat(bg.querySelector('#rhTarget').value) || null,
        unit:         bg.querySelector('#rhUnit').value.trim()   || null,
        active:       true,
      };
      if (!isNew) fields.active = bg.querySelector('#rhActive').value === '1';
      const btn = bg.querySelector('#rhSave');
      btn.disabled = true; btn.textContent = 'Saving…';
      if (isNew) {
        const all = await HabitsData.loadHabits();
        fields.order_index = all.length;
        await HabitsData.addHabit(fields);
      } else {
        await HabitsData.updateHabit(existingHabit.id, fields);
      }
      close(); loadRoutineTracker();
    });
    bg.querySelector('#rhIcon').focus();
  }

  function openDayNoteModal(dateStr) {
    const existing = _dayNotes[dateStr];
    const bg = document.createElement('div');
    bg.className = 'rt-modal-bg';
    bg.innerHTML = `<div class="rt-modal" role="dialog" aria-modal="true">
      <div class="rt-modal-hd">
        <span class="rt-modal-ttl">Note — ${formatDate(dateStr)}</span>
        <button class="rt-modal-x" type="button">×</button>
      </div>
      <div class="rt-field">
        <textarea class="rt-input" id="rtNoteText" maxlength="280" style="resize:vertical;min-height:80px" placeholder="Comment s’est passée la journée ? (280 caractères max)">${esc(existing?.note||'')}</textarea>
        <span style="font-size:12px;color:var(--text-tertiary);text-align:right" id="rtNoteCount">${(existing?.note||'').length}/280</span>
      </div>
      <div class="rt-modal-actions">
        ${existing ? '<button class="rt-mbtn rt-mbtn-danger" id="rtNoteDel" type="button">Supprimer</button>' : ''}
        <button class="rt-mbtn rt-mbtn-sec" id="rtNoteCancel" type="button">Annuler</button>
        <button class="rt-mbtn rt-mbtn-pri" id="rtNoteSave" type="button">Enregistrer</button>
      </div>
    </div>`;
    document.body.appendChild(bg);
    document.body.classList.add('tb-no-scroll');
    const close = () => { bg.remove(); document.body.classList.remove('tb-no-scroll'); };
    bg.querySelector('.rt-modal-x').addEventListener('click', close);
    bg.querySelector('#rtNoteCancel').addEventListener('click', close);
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    bg.querySelector('#rtNoteText').addEventListener('input', e => {
      bg.querySelector('#rtNoteCount').textContent = e.target.value.length + '/280';
    });
    if (existing) {
      bg.querySelector('#rtNoteDel').addEventListener('click', async () => {
        await HabitsData.deleteDayNote(dateStr);
        close(); loadRoutineTracker();
      });
    }
    bg.querySelector('#rtNoteSave').addEventListener('click', async () => {
      const note = bg.querySelector('#rtNoteText').value.trim();
      if (!note) { close(); return; }
      await HabitsData.saveDayNote(dateStr, note);
      close(); loadRoutineTracker();
    });
    bg.querySelector('#rtNoteText').focus();
  }

  function openChallengeModal() {
    const bg = document.createElement('div');
    bg.className = 'rt-modal-bg';
    const activeHabits = _habits.filter(h => h.active);
    bg.innerHTML = `<div class="rt-modal" role="dialog" aria-modal="true">
      <div class="rt-modal-hd">
        <span class="rt-modal-ttl">Lancer un défi</span>
        <button class="rt-modal-x" type="button">×</button>
      </div>
      <div class="rt-field"><label class="rt-label">Nom du défi</label>
        <input class="rt-input" id="rcName" type="text" placeholder="ex. 75 Hard" autocomplete="off"></div>
      <div class="rt-field"><label class="rt-label">Durée (jours)</label>
        <input class="rt-input" id="rcDays" type="number" min="1" value="75"></div>
      <div class="rt-field"><label class="rt-label">Mode</label>
        <select class="rt-input" id="rcMode">
          <option value="strict">Strict : un jour manqué remet la série à zéro</option>
          <option value="lenient">Souple : le jour est juste marqué manqué</option>
        </select></div>
      <div class="rt-field"><label class="rt-label">Include habits</label>
        <div class="rt-chal-habits" id="rcHabits">
          ${activeHabits.map(h => `<div class="rt-chal-habit-opt" data-id="${h.id}">${esc(h.icon||'●')} ${esc(h.name)}</div>`).join('')}
        </div></div>
      <div class="rt-modal-actions">
        <button class="rt-mbtn rt-mbtn-sec" id="rcCancel" type="button">Annuler</button>
        <button class="rt-mbtn rt-mbtn-pri" id="rcSave" type="button">Début</button>
      </div>
    </div>`;
    document.body.appendChild(bg);
    document.body.classList.add('tb-no-scroll');
    const close = () => { bg.remove(); document.body.classList.remove('tb-no-scroll'); };
    bg.querySelector('.rt-modal-x').addEventListener('click', close);
    bg.querySelector('#rcCancel').addEventListener('click', close);
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    bg.querySelectorAll('.rt-chal-habit-opt').forEach(opt => {
      opt.addEventListener('click', () => opt.classList.toggle('selected'));
    });
    bg.querySelector('#rcSave').addEventListener('click', async () => {
      const name = bg.querySelector('#rcName').value.trim();
      const days = parseInt(bg.querySelector('#rcDays').value, 10);
      if (!name || !days || days < 1) return;
      const habitIds = [...bg.querySelectorAll('.rt-chal-habit-opt.selected')].map(o => o.dataset.id);
      if (!habitIds.length) { alert('Choisis au moins une habitude.'); return; }
      const btn = bg.querySelector('#rcSave');
      btn.disabled = true; btn.textContent = 'Lancement…';
      await HabitsData.addChallenge({
        name,
        duration_days: days,
        start_date: todayDateStr,
        habit_ids: habitIds,
        mode: bg.querySelector('#rcMode').value,
        status: 'active',
      });
      close(); loadRoutineTracker();
    });
    bg.querySelector('#rcName').focus();
  }

  document.getElementById('rtAddHabitBtn').addEventListener('click', () => openHabitModal(null));
  document.getElementById('rtStartChallengeBtn').addEventListener('click', () => {
    if (_activeChallenges.length) { alert('Termine ou abandonne d’abord le défi en cours.'); return; }
    openChallengeModal();
  });
  document.getElementById('rtHist').addEventListener('toggle', e => { if (e.target.open) renderHabitGrid(); });
  document.getElementById('rtLoadMore').addEventListener('click', async () => {
    _rtLoadedDays += 10;
    document.getElementById('rtLoadLess').style.display = 'block';
    await loadRoutineTracker();
  });

  document.getElementById('rtLoadLess').addEventListener('click', async () => {
    _rtLoadedDays = 10;
    document.getElementById('rtLoadLess').style.display = 'none';
    await loadRoutineTracker();
    // Scroll today's row into view
    const todayCell = document.querySelector('.rt-cell-date.today-lbl');
    if (todayCell) todayCell.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  // ── Boot ──────────────────────────────────────────────────────
  // Tout part en parallèle : rien n'attend la fin des objectifs.
  updateDayRing();
  setInterval(updateDayRing, 60 * 1000);
  const refreshToday = mountTodayCard(document.getElementById('todayCard'), { uid: user.id, getDate: getActiveDateString });
  showCachedRoutine();
  loadRoutineTracker();
  loadObjectives();
  // Chaque étape est isolée : une erreur ne bloque pas le reste de la page.
  const bootStep = async (name, fn) => { try { await fn(); } catch (e) { console.error('boot:' + name, e); } };
  await bootStep('rollover', rollover);
  await bootStep('processStreak', processStreak);
  await bootStep('loadToday', loadToday);
  await bootStep('renderStreak', renderStreak);
  startTicker();
