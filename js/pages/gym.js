// gym.html — script de la page (extrait du HTML)
import { requireAuth } from '../auth.js';
import { initUserMenu } from '../user-menu.js';
import * as GymData from '../gym-data.js';
import * as TZ from '../tz.js';

await requireAuth();
initUserMenu();

  // ============================================================
  // STATE — exercises and progress data live in Supabase.
  // Gyms and days are config-level and stored in localStorage.
  // ============================================================
  const LS_KEY = 'po_coach_v1';

  function buildDefaultExercises() {
    return CONFIG.defaultExercises.map((e, i) => Object.assign({
      id: 'seed_' + i + '_' + Date.now()
    }, e));
  }
  function normalize(s) {
    s = s || {};
    s.units = s.units || CONFIG.units || 'kg';
    s.gyms  = (Array.isArray(s.gyms)  && s.gyms.length)  ? s.gyms  : CONFIG.gyms.slice();
    s.days  = (Array.isArray(s.days)  && s.days.length)  ? s.days  : CONFIG.days.slice();
    s.exercises = Array.isArray(s.exercises) ? s.exercises : buildDefaultExercises();
    s.logs = (s.logs && typeof s.logs === 'object') ? s.logs : {};
    s.filterGym = s.filterGym || s.gyms[0].id;
    s.filterDay = s.filterDay || s.days[0].id;
    // Split rotation lives in state so the user can edit it via the pill modal.
    // Stored as a plain array of names (e.g. ["Push", "Pull", "Legs", "Rest"]).
    if (!Array.isArray(s.splitRotation) || !s.splitRotation.length) {
      s.splitRotation = (CONFIG.splitRotation || ['Push', 'Pull', 'Legs', 'Rest']).map(x =>
        // CONFIG used ids — map id → display name where possible
        (CONFIG.days || []).find(d => d.id === x) ? (CONFIG.days.find(d => d.id === x).name) :
        (x === 'rest' ? 'Rest' : x.charAt(0).toUpperCase() + x.slice(1))
      );
    }
    if (!s.splitAnchor || !s.splitAnchor.date || s.splitAnchor.index == null) {
      // Map old anchor-by-id to new anchor-by-index, or default to today=index 0.
      const oldId = (CONFIG.splitAnchor && CONFIG.splitAnchor.splitId) || null;
      let idx = 0;
      if (oldId) {
        const oldName = (CONFIG.days || []).find(d => d.id === oldId);
        const targetName = oldName ? oldName.name : (oldId === 'rest' ? 'Rest' : oldId);
        const found = s.splitRotation.findIndex(n => n.toLowerCase() === targetName.toLowerCase());
        if (found >= 0) idx = found;
      }
      s.splitAnchor = {
        date: (CONFIG.splitAnchor && CONFIG.splitAnchor.date) || TZ.todayStr(),
        index: idx
      };
    }
    return s;
  }
  // Gyms and days are config-level; store in localStorage so exercises can
  // reference them by stable string IDs across devices.
  const LS_CONFIG_KEY = 'po_coach_config_v1';
  function loadConfig() {
    try { const r = localStorage.getItem(LS_CONFIG_KEY); if (r) return JSON.parse(r); } catch {}
    return null;
  }
  function saveConfig() {
    try { localStorage.setItem(LS_CONFIG_KEY, JSON.stringify({ gyms: state.gyms, days: state.days })); } catch {}
  }

  let _saveTimer = null;
  function saveState() {
    saveConfig();
    clearTimeout(_saveTimer);
    _saveTimer = setTimeout(() => {
      Promise.all([
        GymData.saveGymProfile({ units: state.units }),
        GymData.saveSplitRotation(state.splitRotation, state.splitAnchor)
      ]).catch(console.error);
    }, 300);
  }

  // Defer initialization — state filled in by initState() at boot
  let state = normalize({});
  document.getElementById('appTitle').textContent = CONFIG.appTitle || 'Progressive Overload Coach';

  // ============================================================
  // HELPERS
  // ============================================================
  const $ = (id) => document.getElementById(id);
  function unit() { return state.units; }
  // Séries en base : { weight, reps } (mode libre, unité du profil) ou
  // { weight_kg, reps, rir… } (programmes). On garde l'original pour le
  // réenregistrer intact quand une autre série du même jour change.
  function logFromSet(s, date) {
    const kg = Number(s.weight_kg) || 0;
    const weight = s.weight != null ? Number(s.weight) || 0
      : state.units === 'lb' ? Math.round(kg * 2.20462 * 10) / 10 : kg;
    return { weight, reps: Number(s.reps) || 0, date, raw: s };
  }
  function rawSet(l) { return l.raw || { weight: l.weight, reps: l.reps }; }
  // « 2026-12-30 » lu comme minuit UTC s'affichait la veille à Montréal
  function logDate(l) { return new Date(l.date.slice(0, 10) + 'T12:00:00'); }
  function uid() { return 'ex_' + Date.now() + '_' + Math.floor(Math.random() * 9999); }
  function gymName(id) { const g = state.gyms.find(x => x.id === id); return g ? g.name : id; }
  function dayName(id) { const d = state.days.find(x => x.id === id); return d ? d.name : id; }
  function estimate1RM(w, r) { if (r < 2) return w; return w * (1 + r / 30); }
  function roundToStep(v, s) { return Math.round(v / s) * s; }
  function getFiltered() {
    return state.exercises.filter(e =>
      (e.gym === state.filterGym || e.gym === 'both') && e.day === state.filterDay);
  }
  function getCurrentEx() {
    const f = getFiltered();
    if (!f.length) return null;
    let ex = f.find(e => e.id === state.currentEx);
    if (!ex) { ex = f[0]; state.currentEx = ex.id; }
    return ex;
  }
  function getLogs() { return (state.logs[state.currentEx] || []).slice(); }

  // Prescription engine — "what should I do next session?"
  // Upgrade trigger: hits CONFIG.upgradeAtReps (default 8) OR the
  // exercise's repMax, whichever fires first. So a 5-8 lifter hits
  // upgrade at 8; a 6-12 lifter ALSO hits it at 8 instead of grinding
  // out 12 reps before adding weight.
  function getRx(ex, logs) {
    if (!logs.length) return null;
    const last = logs[logs.length - 1];
    const { weight, reps } = last;
    const { repMin, repMax, step, bw } = ex;
    const upgradeAt = Math.min(CONFIG.upgradeAtReps || 8, repMax);
    let stuck = 0;
    for (let i = logs.length - 1; i >= 0; i--) {
      if (logs[i].weight === weight) stuck++; else break;
    }
    if (bw) {
      if (reps >= upgradeAt) return { type: 'up', weight: 0, reps: reps + 1, tag: 'Push for more', reason: reps + ' reps — strong. Push for ' + (reps + 1) + ' next time.', bw: true };
      if (reps >= repMin) return { type: 'hold', weight: 0, reps: reps + 1, tag: 'Add a rep', reason: reps + ' reps. Push for ' + (reps + 1) + ' la prochaine fois.', bw: true };
      return { type: 'hold', weight: 0, reps: repMin, tag: 'Repeat', reason: reps + ' reps fell short. Repeat until you hit ' + repMin + '+.', bw: true };
    }
    if (stuck >= 3 && reps < repMin) {
      const dl = roundToStep(weight * 0.9, step);
      return { type: 'down', weight: dl, reps: repMax, tag: 'Allège', reason: 'Bloqué à ' + weight + ' ' + unit() + ' depuis ' + stuck + ' séances. Baisse de 10 % et remonte proprement.' };
    }
    if (reps >= upgradeAt) return { type: 'up', weight: weight + step, reps: repMin, tag: 'Augmente la charge', reason: reps + ' répétitions : ajoute ' + step + ' ' + unit() + '. Vise ' + repMin + '-' + (repMin + 1) + ' la prochaine fois.' };
    if (reps >= repMin && reps < upgradeAt) return { type: 'hold', weight: weight, reps: reps + 1, tag: 'Une répétition de plus', reason: reps + ' répétitions, dans la cible. Garde ' + weight + ' ' + unit() + ' et vise ' + (reps + 1) + '.' };
    return { type: 'hold', weight: weight, reps: repMin, tag: 'Refais pareil', reason: reps + ' répétitions, sous la cible de ' + repMin + ' à ' + upgradeAt + '. Garde ' + weight + ' ' + unit() + ' jusqu’à en faire ' + repMin + '.' };
  }

  // ============================================================
  // RENDER
  // ============================================================
  function renderFilters() {
    $('gymSeg').innerHTML = state.gyms.map(g =>
      '<button class="po-seg-btn ' + (g.id === state.filterGym ? 'active' : '') + '" data-gym="' + g.id + '">' + escape(g.name) + '</button>'
    ).join('');
    $('daySeg').innerHTML = state.days.map(d =>
      '<button class="po-seg-btn ' + (d.id === state.filterDay ? 'active' : '') + '" data-day="' + d.id + '">' + escape(d.name) + '</button>'
    ).join('');
    $('gymSeg').querySelectorAll('.po-seg-btn').forEach(b => {
      b.addEventListener('click', () => { state.filterGym = b.dataset.gym; state.currentEx = null; saveState(); renderAll(); });
    });
    $('daySeg').querySelectorAll('.po-seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        state.filterDay = b.dataset.day;
        state.currentEx = null;
        // User has now manually picked a day — stop auto-overriding to today's split.
        state._userPickedDay = true;
        saveState(); renderAll();
      });
    });
  }
  function renderSelect() {
    const sel = $('exSelect');
    const f = getFiltered();
    const noMsg = $('noExMsg');
    const editBtn = $('editExBtn');
    const logBtn = $('logBtn');
    if (!f.length) {
      sel.innerHTML = '<option>—</option>';
      sel.disabled = true; editBtn.disabled = true; logBtn.disabled = true;
      noMsg.style.display = 'block'; state.currentEx = null;
      return;
    }
    sel.disabled = false; editBtn.disabled = false; logBtn.disabled = false;
    noMsg.style.display = 'none';
    if (!f.find(e => e.id === state.currentEx)) state.currentEx = f[0].id;
    sel.innerHTML = f.map(e => {
      const wLbl = e.bw ? ' · BW' : (e.startWeight ? ' · ' + e.startWeight + unit() : '');
      const sh = e.gym === 'both' ? ' ★' : '';
      return '<option value="' + e.id + '"' + (e.id === state.currentEx ? ' selected' : '') + '>' + escape(e.name) + wLbl + sh + '</option>';
    }).join('');
  }
  function renderForm() {
    const ex = getCurrentEx();
    const banner = $('bwBanner');
    const wField = $('weightField');
    const oneRmLbl = $('oneRmLabel');
    const grid = $('logGrid');
    $('weightLabel').textContent = 'Poids (' + unit() + ')';
    if (ex && ex.bw) {
      banner.classList.add('show');
      wField.style.display = 'none';
      grid.classList.add('po-bw-mode');
      oneRmLbl.textContent = 'Best reps';
    } else {
      banner.classList.remove('show');
      wField.style.display = '';
      grid.classList.remove('po-bw-mode');
      oneRmLbl.textContent = 'Est. 1RM';
    }
  }
  function renderLastSet() {
    const wrap = $('lastSet');
    const v = $('lastSetValue');
    const m = $('lastSetMeta');
    const ex = getCurrentEx();
    const logs = ex ? getLogs() : [];
    if (!ex || !logs.length) { wrap.classList.remove('show'); return; }
    const last = logs[logs.length - 1];
    const setStr = ex.bw ? (last.reps + ' reps') : (last.weight + unit() + ' × ' + last.reps);
    const da = TZ.diffDays(last.date.slice(0, 10), TZ.todayStr());
    const ago = da === 0 ? 'aujourd’hui' : da === 1 ? 'hier' : 'il y a ' + da + ' jours';
    v.textContent = setStr;
    m.textContent = ago;
    wrap.classList.add('show');
  }
  function renderRx() {
    const wrap = $('rxWrap');
    const ex = getCurrentEx();
    if (!ex) { wrap.innerHTML = '<div class="po-rx-empty">Choisis une salle et un jour ci-dessus.</div>'; return; }
    const logs = getLogs();
    const rx = getRx(ex, logs);
    if (!rx) {
      const sw = ex.startWeight, sr = ex.repMin;
      const head = ex.bw
        ? '<span class="po-accent">' + sr + '</span> reps'
        : '<span class="po-accent">' + (sw || 0) + unit() + '</span> × ' + sr + ' reps';
      const reason = ex.bw
        ? 'Aim for ' + ex.repMin + '-' + ex.repMax + ' clean reps. Once you hit ' + ex.repMax + '+, push for more.'
        : 'Hit ' + ex.repMin + '-' + ex.repMax + ' reps. Once logged, the coach will start prescribing.';
      wrap.innerHTML = '<div class="po-rx-card"><div class="po-rx-label">' + escape(ex.name) + ' · starting point</div><div class="po-rx-headline">' + head + '</div><span class="po-rx-tag hold">Commence ici</span><p class="po-rx-reason">' + reason + '</p></div>';
      return;
    }
    const head = rx.bw
      ? '<span class="po-accent">' + rx.reps + '</span> reps'
      : '<span class="po-accent">' + rx.weight + unit() + '</span> × ' + rx.reps + ' reps';
    wrap.innerHTML = '<div class="po-rx-card po-rx-' + rx.type + '"><div class="po-rx-label">' + escape(ex.name) + '</div><div class="po-rx-headline">' + head + '</div><span class="po-rx-tag ' + rx.type + '">' + rx.tag + '</span><p class="po-rx-reason">' + rx.reason + '</p></div>';
  }
  function renderStats() {
    const ex = getCurrentEx();
    const logs = ex ? getLogs() : [];
    if (!logs.length) {
      $('oneRm').innerHTML = '—<span class="po-unit">' + unit() + '</span>';
      $('bestSet').textContent = '—';
      $('sessionCount').textContent = '—';
      return;
    }
    if (ex.bw) {
      const br = Math.max.apply(null, logs.map(l => l.reps));
      $('oneRm').innerHTML = br + '<span class="po-unit">reps</span>';
    } else {
      const orm = Math.max.apply(null, logs.map(l => estimate1RM(l.weight, l.reps)));
      $('oneRm').innerHTML = Math.round(orm) + '<span class="po-unit">' + unit() + '</span>';
    }
    let best = logs[0];
    logs.forEach(l => {
      const cur = ex.bw ? l.reps : estimate1RM(l.weight, l.reps);
      const bestVal = ex.bw ? best.reps : estimate1RM(best.weight, best.reps);
      if (cur > bestVal) best = l;
    });
    $('bestSet').textContent = ex.bw ? (best.reps + 'r') : (best.weight + '×' + best.reps);
    $('sessionCount').textContent = logs.length;
  }
  function renderSparkline() {
    const svg = $('sparkline');
    const empty = $('sparkEmpty');
    const ex = getCurrentEx();
    const logs = ex ? getLogs().slice(-10) : [];
    if (logs.length < 2) {
      svg.style.display = 'none'; empty.style.display = 'block';
      return;
    }
    svg.style.display = 'block'; empty.style.display = 'none';
    const vals = logs.map(l => ex.bw ? l.reps : estimate1RM(l.weight, l.reps));
    const min = Math.min.apply(null, vals);
    const max = Math.max.apply(null, vals);
    const range = max - min || 1;
    const W = 300, H = 60, pad = 4;
    const pts = vals.map((v, i) => {
      const x = pad + (W - pad * 2) * (i / (vals.length - 1));
      const y = H - pad - (H - pad * 2) * ((v - min) / range);
      return [x, y];
    });
    const linePath = pts.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const fillPath = linePath + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + H + ' L' + pts[0][0].toFixed(1) + ' ' + H + ' Z';
    // Keep <defs> in place; replace any prior paths
    const defsHTML = '<defs><linearGradient id="sparkGrad" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="rgba(255,255,255,0.18)"/><stop offset="100%" stop-color="rgba(255,255,255,0)"/></linearGradient></defs>';
    svg.innerHTML = defsHTML
      + '<path class="po-spark-fill" d="' + fillPath + '"/>'
      + '<path class="po-spark-line" d="' + linePath + '"/>';
  }
  function renderHistory() {
    const wrap = $('historyCard');
    const ex = getCurrentEx();
    const logs = ex ? getLogs().slice().reverse() : [];
    if (!logs.length) {
      wrap.innerHTML = '<div class="po-empty">Rien d’enregistré.</div>';
      return;
    }
    wrap.innerHTML = logs.slice(0, 12).map((l, i) => {
      const d = logDate(l);
      const dStr = d.getDate() + '/' + (d.getMonth() + 1);
      const setStr = ex.bw ? (l.reps + ' reps') : (l.weight + unit() + ' × ' + l.reps);
      const realIdx = logs.length - 1 - i; // since we reversed
      return '<div class="po-hist-row">'
        + '<div class="po-hist-date">' + dStr + '</div>'
        + '<div class="po-hist-set">' + setStr + '</div>'
        + '<button class="po-hist-del" data-idx="' + realIdx + '" aria-label="Supprimer">×</button>'
        + '</div>';
    }).join('');
    wrap.querySelectorAll('.po-hist-del').forEach(b => {
      b.addEventListener('click', () => {
        if (!confirm('Supprimer cette entrée ?')) return;
        const realIdx = parseInt(b.dataset.idx, 10);
        const arr = state.logs[state.currentEx] || [];
        const origIdx = arr.length - 1 - realIdx;
        const removed = arr.splice(origIdx, 1)[0];
        if (!arr.length) delete state.logs[state.currentEx];
        else state.logs[state.currentEx] = arr;
        // Re-upsert the day's remaining sets (or pass empty array to clear)
        if (removed) {
          const dateStr = (removed.date || '').slice(0, 10);
          if (dateStr) {
            const remainingSets = arr.filter(l => l.date.slice(0,10) === dateStr).map(rawSet);
            GymData.logExercise(state.currentEx, dateStr, remainingSets).catch(console.error);
          }
        }
        renderAll();
      });
    });
  }
  // Compute today's split from state.splitRotation + state.splitAnchor.
  // Returns the rotation entry name (e.g. "Push" or "Rest") AND the index.
  function todaySplit() {
    try {
      const rot = state.splitRotation;
      if (!rot || !rot.length) return { name: '—', index: 0 };
      const a = new Date(state.splitAnchor.date);
      const t = TZ.nowLocal();
      a.setHours(0,0,0,0); t.setHours(0,0,0,0);
      const diffDays = Math.round((t - a) / 86400000);
      const idx = ((state.splitAnchor.index + diffDays) % rot.length + rot.length) % rot.length;
      return { name: rot[idx], index: idx };
    } catch (e) {
      return { name: (state.splitRotation && state.splitRotation[0]) || '—', index: 0 };
    }
  }
  function todayDateLabel() {
    const d = TZ.nowLocal();
    const dows = ['Dim.','Lun.','Mar.','Mer.','Jeu.','Ven.','Sam.'];
    const mons = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
    return dows[d.getDay()] + ' ' + d.getDate() + ' ' + mons[d.getMonth()];
  }
  function isRestName(name) { return /^rest\b/i.test(name || ''); }
  function splitLabel(name) {
    if (!name) return '—';
    return isRestName(name) ? 'Repos' : 'Jour ' + name;
  }
  function renderDayPill() {
    const split = todaySplit();
    $('dayPillDate').textContent = todayDateLabel();
    const splitEl = $('dayPillSplit');
    splitEl.textContent = splitLabel(split.name);
    splitEl.classList.toggle('is-rest', isRestName(split.name));
  }

  // Build the rep buttons based on the current exercise's repMin/repMax.
  // Always spans repMin → repMax + 2 (a small buffer for over-performing
  // sets that trigger the upgrade signal), capped at 16 buttons total so
  // wide ranges don't break the mobile layout.
  function renderRepsRow() {
    const row = document.getElementById('repsRow');
    if (!row) return;
    const ex = getCurrentEx();
    let repMin, repMax;
    if (ex) {
      repMin = Math.max(1, parseInt(ex.repMin, 10) || 1);
      repMax = Math.max(repMin, parseInt(ex.repMax, 10) || repMin);
    } else {
      repMin = 4; repMax = 12;
    }
    const upper = Math.max(repMax + 2, repMin + 5);
    const end = Math.min(upper, repMin + 15);

    // Preserve the previously-selected rep if it still fits in the new
    // range; otherwise default to the target (repMax).
    const prev = parseInt(row.dataset.value, 10);
    const active = (prev >= repMin && prev <= end) ? prev : repMax;

    let html = '';
    for (let i = repMin; i <= end; i++) {
      html += '<button type="button" class="po-reps-pill' +
        (i === active ? ' active' : '') +
        '" data-v="' + i + '">' + i + '</button>';
    }
    row.innerHTML = html;
    row.dataset.value = String(active);
  }

  function renderAll() {
    renderDayPill();
    renderFilters(); renderSelect(); renderForm(); renderLastSet();
    renderRepsRow();
    renderRx(); renderStats(); renderSparkline(); renderHistory();
    renderTodaysWorkout();
    renderPastWorkouts();
    // Pre-fill weight input with last logged weight (or starting weight)
    const ex = getCurrentEx();
    if (ex && !ex.bw) {
      const logs = getLogs();
      const w = logs.length ? logs[logs.length - 1].weight : (ex.startWeight || 0);
      $('weightInput').value = w;
    }
  }

  // ============================================================
  // TODAY'S WORKOUT + PAST WORKOUTS
  //
  // Reads state.logs, groups by date, surfaces:
  //  - Today: every set logged today, per exercise, with set count + total
  //    volume (kg lifted = sum of weight × reps across all working sets).
  //  - Past: every previous workout day, sorted newest-first, with the
  //    same summary numbers + a DONE badge if the user marked that day.
  //
  // The total volume here is what the composition-estimate uses (combined
  // with the 1RM trend) — more weekly volume + strength gain = more of
  // recent body-weight delta gets attributed to muscle.
  // ============================================================
  let doneDays = {};

  function logsByDay() {
    const byDay = {};
    state.exercises.forEach(ex => {
      (state.logs[ex.id] || []).forEach(l => {
        const dk = l.date.slice(0, 10);
        if (!byDay[dk]) byDay[dk] = [];
        byDay[dk].push({ ex, log: l });
      });
    });
    return byDay;
  }

  function fmtPastDate(dk) {
    const [y, m, d] = dk.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const dows = ['Dim.','Lun.','Mar.','Mer.','Jeu.','Ven.','Sam.'];
    const mons = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
    return dows[dt.getDay()] + ' ' + dt.getDate() + ' ' + mons[dt.getMonth()];
  }

  function summarizeDay(daySets) {
    // daySets: [{ex, log}]. Group by exercise, return {sets: N, vol: kg, perEx: [...]}.
    const byEx = {};
    daySets.forEach(({ex, log}) => {
      if (!byEx[ex.id]) byEx[ex.id] = { ex, sets: [], vol: 0 };
      byEx[ex.id].sets.push(log);
      byEx[ex.id].vol += (log.weight || 0) * (log.reps || 0);
    });
    const perEx = Object.values(byEx);
    const totalSets = perEx.reduce((s, e) => s + e.sets.length, 0);
    const totalVol = perEx.reduce((s, e) => s + e.vol, 0);
    return { perEx, totalSets, totalVol };
  }

  function renderTodaysWorkout() {
    const todayKey = wtDateKey(TZ.nowLocal());
    const all = logsByDay();
    const todaySets = all[todayKey] || [];
    const sum = summarizeDay(todaySets);
    const u = state.units;

    const eyebrow = $('poTwDateLabel');
    const dows = ['Dim.','Lun.','Mar.','Mer.','Jeu.','Ven.','Sam.'];
    const mons = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
    const d = TZ.nowLocal();
    eyebrow.textContent = 'Aujourd’hui · ' + dows[d.getDay()] + ' ' + d.getDate() + ' ' + mons[d.getMonth()];

    $('poTwSetCount').textContent = sum.totalSets;
    $('poTwTotalVol').textContent = Math.round(sum.totalVol).toLocaleString() + ' ' + u + ' soulevés';

    const list = $('poTwList');
    const empty = $('poTwEmpty');
    if (sum.totalSets === 0) {
      list.innerHTML = '';
      empty.classList.remove('hidden');
    } else {
      empty.classList.add('hidden');
      list.innerHTML = sum.perEx.map(e => {
        const top = e.ex.bw
          ? 'top ' + Math.max.apply(null, e.sets.map(s => s.reps)) + ' reps'
          : 'top ' + Math.max.apply(null, e.sets.map(s => s.weight)) + u;
        const meta = e.ex.bw
          ? (e.sets.length + ' set' + (e.sets.length === 1 ? '' : 's') + ' · ' + top)
          : (e.sets.length + ' série' + (e.sets.length === 1 ? '' : 's') + ' · ' + top + ' · ' + Math.round(e.vol).toLocaleString('fr-CA') + ' ' + u);
        return '<li class="po-tw-row">'
          + '<span class="po-tw-row-name">' + escape(e.ex.name) + '</span>'
          + '<span class="po-tw-row-meta">' + meta + '</span>'
          + '</li>';
      }).join('');
    }

    // Done button state
    const btn = $('poTwDoneBtn');
    const isDone = !!doneDays[todayKey];
    btn.textContent = isDone ? '✓ Done' : 'Mark workout done';
    btn.classList.toggle('is-done', isDone);
    btn.disabled = sum.totalSets === 0 && !isDone;
    btn.style.opacity = btn.disabled ? '0.4' : '';
  }

  function renderPastWorkouts() {
    const todayKey = wtDateKey(TZ.nowLocal());
    const all = logsByDay();
    const past = Object.entries(all)
      .filter(([dk]) => dk !== todayKey)
      .sort((a, b) => b[0].localeCompare(a[0]));
    $('poTwPastCount').textContent = past.length;
    const body = $('poTwPastBody');
    if (!past.length) {
      body.innerHTML = '<div class="po-tw-past-empty">Aucune séance passée.</div>';
      return;
    }
    const u = state.units;
    body.innerHTML = past.slice(0, 30).map(([dk, sets]) => {
      const sum = summarizeDay(sets);
      const isDone = !!doneDays[dk];
      const exNames = sum.perEx.map(e => e.ex.name).slice(0, 3).join(', ')
        + (sum.perEx.length > 3 ? '…' : '');
      return '<div class="po-tw-past-day">'
        + '<div class="po-tw-past-day-h">'
        +   '<span class="po-tw-past-day-date">' + fmtPastDate(dk) + '</span>'
        +   '<span class="po-tw-past-day-summary">'
        +     sum.totalSets + ' sets · ' + Math.round(sum.totalVol).toLocaleString() + ' ' + u
        +     (isDone ? ' <span class="po-tw-past-day-done">Fait</span>' : '')
        +   '</span>'
        + '</div>'
        + '<div class="po-tw-past-day-summary" style="margin-top:6px; font-size:12px; color:var(--text-3);">'
        +   escape(exNames)
        + '</div>'
        + '</div>';
    }).join('');
  }

  $('poTwDoneBtn').addEventListener('click', () => {
    const todayKey = wtDateKey(TZ.nowLocal());
    const nowDone = !doneDays[todayKey];
    if (nowDone) doneDays[todayKey] = new Date().toISOString();
    else delete doneDays[todayKey];
    GymData.setWorkoutDone(todayKey, nowDone).catch(console.error);
    renderTodaysWorkout();
    renderPastWorkouts();
  });
  $('poTwPastToggle').addEventListener('click', () => {
    const body = $('poTwPastBody');
    const toggle = $('poTwPastToggle');
    const open = body.style.display !== 'none';
    body.style.display = open ? 'none' : 'flex';
    body.style.flexDirection = 'column';
    toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
  });

  // ============================================================
  // EVENT WIRING
  // ============================================================
  // Tap the day pill → opens the rotation editor so you can rename /
  // reorder / add / delete entries (e.g. switch Push/Pull/Legs/Rest to
  // Legs/Arms/Back/Chest). Long-press isn't a thing on web reliably so
  // this is the only action — the day filter still auto-snaps on load.
  $('dayPill').addEventListener('click', () => openRotationModal());

  // First-load nicety: if today's split matches one of the day filters
  // by name (case-insensitive) and the user hasn't manually picked one,
  // pre-select that day.
  (function autoSelectTodaySplit() {
    const s = todaySplit();
    if (!s.name || isRestName(s.name) || state._userPickedDay) return;
    const match = state.days.find(d => d.name.toLowerCase() === s.name.toLowerCase());
    if (match) state.filterDay = match.id;
  })();

  $('exSelect').addEventListener('change', e => {
    state.currentEx = e.target.value; renderAll();
  });
  $('weightDownBtn').addEventListener('click', () => {
    const ex = getCurrentEx(); if (!ex || ex.bw) return;
    const w = parseFloat($('weightInput').value) || 0;
    $('weightInput').value = Math.max(0, w - (ex.step || 2.5));
    window.haptic && window.haptic('light');
  });
  $('weightUpBtn').addEventListener('click', () => {
    const ex = getCurrentEx(); if (!ex || ex.bw) return;
    const w = parseFloat($('weightInput').value) || 0;
    $('weightInput').value = w + (ex.step || 2.5);
    window.haptic && window.haptic('light');
  });
  // Delegated click handler — reps row is regenerated per exercise via
  // renderRepsRow(), so we listen on the container rather than the
  // individual buttons.
  $('repsRow').addEventListener('click', (e) => {
    const p = e.target.closest('.po-reps-pill');
    if (!p) return;
    $('repsRow').querySelectorAll('.po-reps-pill').forEach(x => x.classList.remove('active'));
    p.classList.add('active');
    $('repsRow').dataset.value = p.dataset.v;
    window.haptic && window.haptic('light');
  });
  $('logDate').value = $('logDate').max = TZ.todayStr();
  $('logDate').addEventListener('change', e => { if (!e.target.value) e.target.value = TZ.todayStr(); $('logDatePast').hidden = e.target.value === TZ.todayStr(); });
  $('logBtn').addEventListener('click', () => {
    const ex = getCurrentEx();
    if (!ex) return;
    const reps = parseInt($('repsRow').dataset.value, 10) || 0;
    if (reps <= 0) { alert('Choisis un nombre de répétitions.'); return; }
    const w = ex.bw ? 0 : (parseFloat($('weightInput').value) || 0);
    if (!ex.bw && w <= 0) { alert('Entre un poids.'); return; }
    const dateStr = $('logDate').value || TZ.todayStr();
    if (dateStr > TZ.todayStr()) { alert('Cette date est dans le futur.'); return; }
    const arr = state.logs[ex.id] || [];
    // Le jour est celui de Montréal, jamais l'heure UTC : après 19 h l'UTC est déjà
    // demain, et la série était exclue de l'enregistrement du jour.
    arr.push({ weight: w, reps: reps, date: dateStr });
    // Série passée : rangée à sa date, pour que « Dernière fois » reste la plus récente
    arr.sort((a, b) => a.date.slice(0, 10) < b.date.slice(0, 10) ? -1 : a.date.slice(0, 10) > b.date.slice(0, 10) ? 1 : 0);
    state.logs[ex.id] = arr;
    const todaySets = arr.filter(l => l.date.slice(0,10) === dateStr).map(rawSet);
    GymData.logExercise(ex.id, dateStr, todaySets)
      .then(() => window.allinToast && window.allinToast(dateStr === TZ.todayStr() ? 'Série enregistrée' : 'Série enregistrée au ' + TZ.fmtFr(dateStr, { day: 'numeric', month: 'long' })))
      .catch(e => { console.error(e); window.allinToast && window.allinToast('Série non enregistrée. Vérifie ta connexion et réessaie.', 'error'); });
    renderAll();
    // Strength changed → composition estimate may shift
    if (typeof wtRender === 'function') wtRender();
    // Tiny pulse on the button so the user feels the save
    window.haptic && window.haptic('success');
    const btn = $('logBtn');
    btn.style.transition = 'transform 0.15s';
    btn.style.transform = 'scale(0.96)';
    setTimeout(() => { btn.style.transform = ''; }, 160);
  });

  // ============================================================
  // EXERCISE MODAL (add / edit)
  // ============================================================
  let editingExId = null;
  let modalGym = null, modalDay = null;
  function renderModalSegs() {
    $('exGymSeg').innerHTML = state.gyms.map(g =>
      '<button data-gym="' + g.id + '" class="' + (modalGym === g.id ? 'active' : '') + '">' + escape(g.name) + '</button>'
    ).join('') + '<button data-gym="both" class="' + (modalGym === 'both' ? 'active' : '') + '">Both</button>';
    $('exDaySeg').innerHTML = state.days.map(d =>
      '<button data-day="' + d.id + '" class="' + (modalDay === d.id ? 'active' : '') + '">' + escape(d.name) + '</button>'
    ).join('');
    $('exGymSeg').querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => {
        modalGym = b.dataset.gym;
        $('exGymSeg').querySelectorAll('button').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
      });
    });
    $('exDaySeg').querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => {
        modalDay = b.dataset.day;
        $('exDaySeg').querySelectorAll('button').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
      });
    });
  }
  function openExModal(mode, ex) {
    editingExId = mode === 'edit' ? ex.id : null;
    $('exModalTitle').textContent = mode === 'edit' ? 'Modifier l’exercice' : 'Ajouter un exercice';
    $('exDelete').style.display = mode === 'edit' ? 'block' : 'none';
    if (mode === 'edit') {
      $('exName').value = ex.name;
      modalGym = ex.gym;
      modalDay = ex.day;
      $('exBw').checked = !!ex.bw;
      $('exStartWeight').value = ex.startWeight || 0;
      $('exRepMin').value = ex.repMin;
      $('exRepMax').value = ex.repMax;
      $('exStep').value = ex.step;
    } else {
      $('exName').value = '';
      modalGym = state.filterGym;
      modalDay = state.filterDay;
      $('exBw').checked = false;
      $('exStartWeight').value = 20;
      $('exRepMin').value = 6;
      $('exRepMax').value = 8;
      $('exStep').value = 2.5;
    }
    renderModalSegs();
    toggleBwFields();
    $('exModalBg').classList.add('show');
    setTimeout(() => $('exName').focus(), 60);
  }
  function toggleBwFields() {
    const isBw = $('exBw').checked;
    $('exStartWeightField').style.display = isBw ? 'none' : '';
    $('exStepField').style.display = isBw ? 'none' : '';
  }
  $('exBw').addEventListener('change', toggleBwFields);
  $('addExBtn').addEventListener('click', () => openExModal('add'));
  $('editExBtn').addEventListener('click', () => {
    const ex = getCurrentEx();
    if (ex) openExModal('edit', ex);
  });
  $('exModalCancel').addEventListener('click', () => $('exModalBg').classList.remove('show'));
  $('exModalSave').addEventListener('click', () => {
    const name = $('exName').value.trim();
    if (!name) { alert('Le nom est obligatoire.'); return; }
    if (!modalGym) { alert('Choisis une salle.'); return; }
    if (!modalDay) { alert('Choisis un jour.'); return; }
    const isBw = $('exBw').checked;
    const repMin = parseInt($('exRepMin').value, 10) || 6;
    const repMax = parseInt($('exRepMax').value, 10) || 8;
    const data = {
      name, gym: modalGym, day: modalDay,
      bw: isBw,
      startWeight: isBw ? 0 : (parseFloat($('exStartWeight').value) || 0),
      repMin, repMax,
      step: isBw ? 1 : (parseFloat($('exStep').value) || 2.5)
    };
    if (editingExId) {
      const ex = state.exercises.find(e => e.id === editingExId);
      if (ex) Object.assign(ex, data);
      GymData.updateExercise(editingExId, data).catch(console.error);
    } else {
      // Optimistically add with temp id, then replace with Supabase id
      const tempId = 'tmp_' + Date.now();
      const ex = Object.assign({ id: tempId }, data);
      state.exercises.push(ex);
      state.currentEx = tempId;
      state.filterGym = (modalGym === 'both') ? state.filterGym : modalGym;
      state.filterDay = modalDay;
      GymData.addExercise({ ...data, position: state.exercises.length - 1 }).then(saved => {
        // Swap temp id for real UUID in state
        const idx = state.exercises.findIndex(e => e.id === tempId);
        if (idx >= 0) { state.exercises[idx].id = saved.id; if (state.currentEx === tempId) state.currentEx = saved.id; }
        state.logs[saved.id] = state.logs[tempId] || [];
        delete state.logs[tempId];
      }).catch(console.error);
    }
    $('exModalBg').classList.remove('show');
    renderAll();
  });
  $('exDelete').addEventListener('click', () => {
    if (!editingExId) return;
    if (!confirm('Supprimer cet exercice et toutes ses séries ?')) return;
    const idToDelete = editingExId;
    state.exercises = state.exercises.filter(e => e.id !== idToDelete);
    delete state.logs[idToDelete];
    if (state.currentEx === idToDelete) state.currentEx = null;
    editingExId = null;
    GymData.deleteExercise(idToDelete).catch(console.error);
    $('exModalBg').classList.remove('show');
    renderAll();
  });

  // ============================================================
  // ROTATION EDITOR (tap the day pill)
  // Edit the split cycle in place: rename, reorder, add, delete.
  // "Aujourd’hui →" jumps the cycle anchor to any entry, so you can change
  // both the order AND which day in that order is "today".
  // ============================================================
  let rotDraft = null;          // working copy while modal is open
  let rotDraftTodayIdx = 0;     // which entry IS today in the draft

  function openRotationModal() {
    rotDraft = (state.splitRotation || []).slice();
    if (!rotDraft.length) rotDraft = ['Push', 'Pull', 'Legs', 'Rest'];
    rotDraftTodayIdx = todaySplit().index;
    if (rotDraftTodayIdx >= rotDraft.length) rotDraftTodayIdx = 0;
    renderRotList();
    $('rotModalBg').classList.add('show');
  }

  function renderRotList() {
    const list = $('rotList');
    list.innerHTML = rotDraft.map((name, i) => {
      const isToday = (i === rotDraftTodayIdx);
      return '<div class="rot-row ' + (isToday ? 'is-today' : '') + '" data-i="' + i + '">'
        + '<span class="rot-row-num">' + (i + 1) + '</span>'
        + '<input type="text" value="' + escape(name) + '" placeholder="ex. Bras" maxlength="30">'
        + (isToday
            ? '<span class="rot-today-tag">Aujourd’hui</span>'
            : '<button type="button" class="rot-today-btn" data-action="today">Aujourd’hui →</button>')
        + '<button type="button" class="rot-mini" data-action="up"   aria-label="Move up">↑</button>'
        + '<button type="button" class="rot-mini" data-action="down" aria-label="Move down">↓</button>'
        + '<button type="button" class="rot-mini rot-mini-del" data-action="del" aria-label="Supprimer">×</button>'
        + '</div>';
    }).join('');
    list.querySelectorAll('.rot-row').forEach(row => {
      const i = parseInt(row.dataset.i, 10);
      row.querySelector('input').addEventListener('input', e => { rotDraft[i] = e.target.value; });
      const upBtn = row.querySelector('[data-action="up"]');
      const dnBtn = row.querySelector('[data-action="down"]');
      const delBtn = row.querySelector('[data-action="del"]');
      const todayBtn = row.querySelector('[data-action="today"]');
      if (upBtn) upBtn.addEventListener('click', () => {
        if (i === 0) return;
        [rotDraft[i-1], rotDraft[i]] = [rotDraft[i], rotDraft[i-1]];
        if (rotDraftTodayIdx === i)   rotDraftTodayIdx = i - 1;
        else if (rotDraftTodayIdx === i - 1) rotDraftTodayIdx = i;
        renderRotList();
      });
      if (dnBtn) dnBtn.addEventListener('click', () => {
        if (i >= rotDraft.length - 1) return;
        [rotDraft[i+1], rotDraft[i]] = [rotDraft[i], rotDraft[i+1]];
        if (rotDraftTodayIdx === i)   rotDraftTodayIdx = i + 1;
        else if (rotDraftTodayIdx === i + 1) rotDraftTodayIdx = i;
        renderRotList();
      });
      if (delBtn) delBtn.addEventListener('click', () => {
        if (rotDraft.length <= 1) { alert('Il faut au moins un jour dans le cycle.'); return; }
        rotDraft.splice(i, 1);
        if (rotDraftTodayIdx >= rotDraft.length) rotDraftTodayIdx = rotDraft.length - 1;
        else if (i < rotDraftTodayIdx) rotDraftTodayIdx--;
        renderRotList();
      });
      if (todayBtn) todayBtn.addEventListener('click', () => {
        rotDraftTodayIdx = i;
        renderRotList();
      });
    });
  }

  $('rotAddBtn').addEventListener('click', () => {
    rotDraft.push('Nouveau jour');
    renderRotList();
    // Focus the newly added input
    setTimeout(() => {
      const inputs = $('rotList').querySelectorAll('input');
      const last = inputs[inputs.length - 1];
      if (last) { last.focus(); last.select(); }
    }, 30);
  });
  $('rotCancel').addEventListener('click', () => {
    $('rotModalBg').classList.remove('show');
    rotDraft = null;
  });
  $('rotSave').addEventListener('click', () => {
    // Trim + drop empty entries
    const cleaned = rotDraft.map(s => (s || '').trim()).filter(Boolean);
    if (!cleaned.length) { alert('Il faut au moins un jour dans le cycle.'); return; }
    let newTodayIdx = rotDraftTodayIdx;
    if (newTodayIdx >= cleaned.length) newTodayIdx = 0;
    state.splitRotation = cleaned;
    state.splitAnchor = {
      date: TZ.todayStr(),
      index: newTodayIdx
    };
    saveState();
    $('rotModalBg').classList.remove('show');
    rotDraft = null;
    renderAll();
  });

  // ============================================================
  // SETTINGS MODAL (gyms, days, units, data)
  // ============================================================
  function renderSettings() {
    $('setUnitsSeg').querySelectorAll('button').forEach(b => {
      b.classList.toggle('active', b.dataset.u === state.units);
    });
    $('setGyms').innerHTML = state.gyms.map((g, i) =>
      '<div class="po-set-row" data-i="' + i + '">'
      + '<input type="text" value="' + escape(g.name) + '" data-field="name" placeholder="Nom de la salle">'
      + '<button class="po-mini-btn" data-action="del" aria-label="Supprimer">×</button>'
      + '</div>'
    ).join('');
    $('setDays').innerHTML = state.days.map((d, i) =>
      '<div class="po-set-row" data-i="' + i + '">'
      + '<input type="text" value="' + escape(d.name) + '" data-field="name" placeholder="Nom du jour">'
      + '<button class="po-mini-btn" data-action="del" aria-label="Supprimer">×</button>'
      + '</div>'
    ).join('');
    $('setGyms').querySelectorAll('.po-set-row').forEach(row => {
      const i = parseInt(row.dataset.i, 10);
      row.querySelector('input').addEventListener('input', e => {
        state.gyms[i].name = e.target.value;
        saveState();
      });
      row.querySelector('[data-action="del"]').addEventListener('click', () => {
        if (state.gyms.length <= 1) { alert('Il faut au moins une salle.'); return; }
        if (!confirm('Retirer « ' + state.gyms[i].name + ' » ? Ses exercices seront masqués jusqu’à ce que tu les ranges ailleurs.')) return;
        state.gyms.splice(i, 1);
        if (!state.gyms.find(g => g.id === state.filterGym)) state.filterGym = state.gyms[0].id;
        saveState(); renderSettings(); renderAll();
      });
    });
    $('setDays').querySelectorAll('.po-set-row').forEach(row => {
      const i = parseInt(row.dataset.i, 10);
      row.querySelector('input').addEventListener('input', e => {
        state.days[i].name = e.target.value;
        saveState();
      });
      row.querySelector('[data-action="del"]').addEventListener('click', () => {
        if (state.days.length <= 1) { alert('Il faut au moins un jour.'); return; }
        if (!confirm('Retirer « ' + state.days[i].name + ' » ?')) return;
        state.days.splice(i, 1);
        if (!state.days.find(d => d.id === state.filterDay)) state.filterDay = state.days[0].id;
        saveState(); renderSettings(); renderAll();
      });
    });
  }
  $('settingsBtn').addEventListener('click', () => {
    renderSettings();
    $('setModalBg').classList.add('show');
  });
  $('setModalClose').addEventListener('click', () => {
    $('setModalBg').classList.remove('show');
    renderAll();
  });
  function syncGymUnitToggle() {
    document.querySelectorAll('#gymUnitRow .gym-unit-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.u === state.units);
    });
  }

  document.querySelectorAll('#gymUnitRow .gym-unit-btn').forEach(b => {
    b.addEventListener('click', () => {
      state.units = b.dataset.u; saveState();
      syncGymUnitToggle();
      $('setUnitsSeg').querySelectorAll('button').forEach(x => x.classList.toggle('active', x.dataset.u === state.units));
      if (typeof wtRender === 'function') wtRender();
      if (typeof _renderPRList === 'function' && _prData) _renderPRList(_prSort);
    });
  });

  $('setUnitsSeg').querySelectorAll('button').forEach(b => {
    b.addEventListener('click', () => {
      state.units = b.dataset.u; saveState();
      $('setUnitsSeg').querySelectorAll('button').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      syncGymUnitToggle();
      if (typeof wtRender === 'function') wtRender();
      if (typeof _renderPRList === 'function' && _prData) _renderPRList(_prSort);
    });
  });
  $('setAddGym').addEventListener('click', () => {
    const name = (prompt('Nom de la nouvelle salle :') || '').trim();
    if (!name) return;
    const id = 'g_' + Date.now();
    state.gyms.push({ id, name });
    saveState(); renderSettings(); renderAll();
  });
  $('setAddDay').addEventListener('click', () => {
    const name = (prompt('Nom du nouveau jour :') || '').trim();
    if (!name) return;
    const id = 'd_' + Date.now();
    state.days.push({ id, name });
    saveState(); renderSettings(); renderAll();
  });

  // Export / Import / Reset
  $('setExport').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'po-coach-data-' + TZ.todayStr() + '.json';
    a.click(); URL.revokeObjectURL(url);
  });
  $('setImport').addEventListener('click', () => $('setImportFile').click());
  $('setImportFile').addEventListener('change', e => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!confirm('Remplacer toutes les données par ce fichier ? C’est définitif.')) return;
        state = normalize(parsed);
        saveState(); renderSettings(); renderAll();
      } catch (err) { alert('Import impossible : ' + err.message); }
    };
    reader.readAsText(file);
  });
  $('setReset').addEventListener('click', () => {
    if (!confirm('Tout supprimer (séries, exercices, poids, réglages) ? C’est définitif.')) return;
    localStorage.removeItem(LS_CONFIG_KEY);
    state = normalize({});
    GymData.saveGymProfile({ units: state.units }).catch(console.error);
    $('setModalBg').classList.remove('show');
    renderAll();
  });

  function escape(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // ============================================================
  // WEIGHT TRACKER + COMPOSITION ESTIMATE + PROGRESS PHOTOS
  // All persisted to localStorage:
  //   po_coach_weights : [{ dateKey:'YYYY-MM-DD', weight:Number }]
  //   po_coach_photos  : [{ id, dataUrl, dateKey, weight }]
  // ============================================================
  const PHOTO_KEY = 'po_coach_photos';

  function wtDateKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }
  function wtParseKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function wtSmoothPath(points) {
    if (!points.length) return '';
    if (points.length === 1) return 'M ' + points[0].x + ' ' + points[0].y;
    let d = 'M ' + points[0].x.toFixed(2) + ' ' + points[0].y.toFixed(2);
    for (let i = 1; i < points.length; i++) {
      const prev = points[i-1], curr = points[i];
      const cx = (prev.x + curr.x) / 2;
      d += ' Q ' + cx.toFixed(2) + ' ' + prev.y.toFixed(2) + ', ' + cx.toFixed(2) + ' ' + ((prev.y + curr.y)/2).toFixed(2);
      d += ' T ' + curr.x.toFixed(2) + ' ' + curr.y.toFixed(2);
    }
    return d;
  }

  let wtEntries = [];  // loaded in initState()
  let _wtRecent = [];  // last-rendered slice, for tooltip interaction

  function wtSaveEntry(weight) {
    const key = wtDateKey(TZ.nowLocal());
    const existing = wtEntries.find(e => e.dateKey === key);
    if (existing) existing.weight = weight;
    else { wtEntries.push({ dateKey: key, weight }); wtEntries.sort((a,b) => a.dateKey.localeCompare(b.dateKey)); }
    GymData.logWeight(key, weight, state.units).catch(console.error);
    wtRender();
  }

  function wtRender() {
    const last = wtEntries[wtEntries.length - 1] || null;
    const todayKey = wtDateKey(TZ.nowLocal());
    const todayEntry = wtEntries.find(e => e.dateKey === todayKey);
    const u = state.units;

    // Sync unit labels everywhere
    $('wtUnit').textContent = u;
    $('wtUnitStatic').textContent = u;
    $('wtNum').textContent = last ? last.weight.toFixed(1) : '—';

    // Locked vs input
    if (todayEntry) {
      $('wtEmpty').classList.add('hidden');
      $('wtLockedValue').textContent = todayEntry.weight.toFixed(1) + ' ' + u;
      $('wtLocked').classList.remove('hidden');
      $('wtInputRow').classList.add('hidden');
    } else {
      if (wtEntries.length === 0) $('wtEmpty').classList.remove('hidden');
      else $('wtEmpty').classList.add('hidden');
      $('wtLocked').classList.add('hidden');
      $('wtInputRow').classList.remove('hidden');
      if (last && !$('wtInput').value) $('wtInput').value = last.weight.toFixed(1);
    }

    // Chart, delta, composition need 2+ entries
    if (wtEntries.length >= 2) {
      $('wtChartWrap').classList.remove('hidden');
      $('wtLegend').classList.remove('hidden');
      wtRenderChart();
      wtRenderDelta();
      wtRenderComposition();
    } else {
      $('wtChartWrap').classList.add('hidden');
      $('wtLegend').classList.add('hidden');
      $('wtDelta').classList.add('hidden');
      $('wtComp').classList.add('hidden');
    }
    wtRenderStreak();
  }

  // Streak — consecutive days ending at today (or yesterday if today
  // hasn't been logged yet) with at least one weight entry.
  function wtRenderStreak() {
    const el = $('wtStreak');
    let streak = 0;
    let cursor = TZ.nowLocal();
    if (!wtEntries.find(e => e.dateKey === wtDateKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (wtEntries.find(e => e.dateKey === wtDateKey(cursor))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    if (streak >= 2) {
      $('wtStreakNum').textContent = streak + ' jours de suite';
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  function wtRenderChart() {
    _wtRecent = wtEntries.slice(-30);
    const recent = _wtRecent;
    const MONTHS_SHORT = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
    const weights = recent.map(e => e.weight);
    const wMin = Math.min.apply(null, weights);
    const wMax = Math.max.apply(null, weights);
    const pad = Math.max((wMax - wMin) * 0.18, 0.6);
    const yMin = wMin - pad, yMax = wMax + pad;
    // SVG viewBox: 0 0 360 220
    // data area: x from 44 to 352, y from 18 to 196 (leaving room for labels)
    const xLeft = 44, xRight = 352, yTop = 18, yBot = 196;
    const xFor = (i) => recent.length === 1 ? ((xLeft + xRight) / 2) : xLeft + (i / (recent.length - 1)) * (xRight - xLeft);
    const yFor = (w) => yBot - ((w - yMin) / (yMax - yMin)) * (yBot - yTop);
    const points = recent.map((e, i) => ({ x: xFor(i), y: yFor(e.weight) }));
    const linePath = wtSmoothPath(points);
    const areaPath = linePath + ' L' + xRight.toFixed(1) + ',' + yBot + ' L' + xLeft.toFixed(1) + ',' + yBot + ' Z';

    // 7d moving avg
    const avgPoints = recent.map((_, i) => {
      const win = recent.slice(Math.max(0, i - 6), i + 1);
      return { x: xFor(i), y: yFor(win.reduce((s, p) => s + p.weight, 0) / win.length) };
    });

    let html = '<path class="wt-avg-line" d="' + wtSmoothPath(avgPoints) + '"/>'
             + '<path class="wt-area" d="' + areaPath + '"/>'
             + '<path class="wt-line" filter="url(#wtGlow)" d="' + linePath + '"/>';

    // Crosshair
    html += '<line class="wt-crosshair" id="wtCrosshair" x1="0" y1="' + yTop + '" x2="0" y2="' + yBot + '" style="display:none"/>';

    // Dots — skip dense clusters
    const step = recent.length > 20 ? Math.ceil(recent.length / 18) : 1;
    points.forEach((p, i) => {
      const isLast = i === points.length - 1;
      if (!isLast && i % step !== 0) return;
      html += '<circle class="' + (isLast ? 'wt-dot-today' : 'wt-dot') + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (isLast ? 6 : 3.5) + '"/>';
    });

    // Hit targets (every point)
    points.forEach((p, i) => {
      html += '<circle class="wt-hit" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="18" data-wi="' + i + '"/>';
    });

    $('wtChartContent').innerHTML = html;

    // Y-axis labels inside SVG
    const yMid = (yMax + yMin) / 2;
    const yLabelData = [[yMax, yFor(yMax)], [yMid, yFor(yMid)], [yMin, yFor(yMin)]];
    $('wtYLabels').innerHTML = yLabelData.map(([v, y]) =>
      '<text class="wt-ylabel" x="6" y="' + (y + 3.5).toFixed(1) + '" text-anchor="start">' + v.toFixed(1) + '</text>'
    ).join('');

    // X-axis date labels
    const lblStep = Math.max(1, Math.ceil(recent.length / 5));
    let xlHtml = '';
    points.forEach((p, i) => {
      if (i % lblStep !== 0 && i !== points.length - 1) return;
      const [, m, d] = recent[i].dateKey.split('-');
      xlHtml += '<text class="wt-xlabel" x="' + p.x.toFixed(1) + '" y="214" text-anchor="middle">'
              + parseInt(d) + ' ' + MONTHS_SHORT[parseInt(m) - 1] + '</text>';
    });
    $('wtXLabels').innerHTML = xlHtml;

    // Meta text
    $('wtMeta').textContent = wtEntries.length + (wtEntries.length === 1 ? ' pesée' : ' pesées') + ' · ' + recent.length + ' affichées';

    // Tooltip interaction
    let _wtTipTimer = null;
    $('wtChartContent').querySelectorAll('.wt-hit').forEach(el => {
      const show = () => {
        const i = parseInt(el.dataset.wi);
        const entry = _wtRecent[i];
        if (!entry) return;
        const tip = $('wtTooltip');
        const [yr, mo, dy] = entry.dateKey.split('-');
        tip.textContent = parseInt(dy) + ' ' + MONTHS_SHORT[parseInt(mo) - 1] + ' ' + yr + '  ·  ' + entry.weight.toFixed(1) + ' ' + state.units;
        // Map SVG coord → screen coord (preserveAspectRatio=none, full-width)
        const wrapEl = $('wtChartWrap');
        const svgEl = wrapEl.querySelector('svg');
        const dotX = (points[i].x / 360) * svgEl.offsetWidth;
        const dotY = (points[i].y / 220) * svgEl.offsetHeight;
        const tipW = 170;
        tip.style.left = Math.min(svgEl.offsetWidth - tipW / 2 - 6, Math.max(tipW / 2 + 6, dotX)) + 'px';
        tip.style.top = Math.max(4, dotY - 48) + 'px';
        tip.style.bottom = 'auto';
        tip.classList.remove('hidden');
        const cr = document.getElementById('wtCrosshair');
        if (cr) { cr.setAttribute('x1', points[i].x.toFixed(1)); cr.setAttribute('x2', points[i].x.toFixed(1)); cr.style.display = ''; }
        clearTimeout(_wtTipTimer);
        _wtTipTimer = setTimeout(() => { tip.classList.add('hidden'); if (cr) cr.style.display = 'none'; }, 2500);
      };
      el.addEventListener('click', show);
      el.addEventListener('touchstart', show, { passive: true });
    });
  }

  function wtRenderDelta() {
    const last = wtEntries[wtEntries.length - 1];
    const lastDate = wtParseKey(last.dateKey);
    const cutoff = new Date(lastDate); cutoff.setDate(cutoff.getDate() - 7);
    const baseline = wtEntries.find(e => wtParseKey(e.dateKey) >= cutoff) || wtEntries[0];
    const diff = last.weight - baseline.weight;
    const el = $('wtDelta');
    if (Math.abs(diff) < 0.05) { el.classList.add('hidden'); return; }
    const arrow = diff > 0 ? '↑' : '↓';
    const sign = diff > 0 ? '+' : '−';
    el.textContent = arrow + ' ' + sign + Math.abs(diff).toFixed(1) + ' ' + state.units + ' sur 7 jours';
    el.classList.toggle('up',   diff > 0);
    el.classList.toggle('down', diff < 0);
    el.classList.remove('hidden');
  }

  // ============================================================
  // COMPOSITION ESTIMATE — muscle vs fat from weight + strength trend
  //
  // Math:
  //   weightDelta   = current weight − weight ~30 days ago
  //   strengthDelta = avg of (current 1RM / 1RM 30 days ago across all
  //                   exercises with logs in BOTH windows)
  //   yearsTraining → max muscle gain rate per week:
  //     1y → 0.45 kg, 2y → 0.23 kg, 3y+ → 0.11 kg (Lyle McDonald's
  //     model — cited intermediate intermediate values are real ceilings)
  //   estimated muscle gain = max muscle rate × weeks × (1 + strengthDelta)
  //                           clipped to [0, weightDelta]
  //   estimated fat gain    = weightDelta − estimated muscle gain
  //
  // If you LOSE weight: any positive strength delta means you're keeping
  // (or building) muscle, so the loss is mostly fat.
  // ============================================================
  function wtRenderComposition() {
    const compEl = $('wtComp');
    if (!CONFIG.composition || !CONFIG.composition.enabled) {
      compEl.classList.add('hidden'); return;
    }
    const window = CONFIG.composition.windowDays || 30;
    if (wtEntries.length < 2) { compEl.classList.add('hidden'); return; }

    const now = wtParseKey(wtEntries[wtEntries.length - 1].dateKey);
    const start = new Date(now); start.setDate(start.getDate() - window);

    // Find weight at start of window (closest entry on or after start)
    const startEntry = wtEntries.find(e => wtParseKey(e.dateKey) >= start);
    const endEntry = wtEntries[wtEntries.length - 1];
    if (!startEntry || startEntry === endEntry) { compEl.classList.add('hidden'); return; }
    const weightDelta = endEntry.weight - startEntry.weight;
    const actualDays = Math.max(1, Math.round((wtParseKey(endEntry.dateKey) - wtParseKey(startEntry.dateKey)) / 86400000));
    const weeks = actualDays / 7;

    // Strength delta — for each exercise, take the AVG 1RM of logs inside
    // the window vs AVG of logs of equal count just before the window.
    let strengthRatios = [];
    let workoutDays = new Set();
    let totalVolumeInWindow = 0;
    state.exercises.forEach(ex => {
      const logs = (state.logs[ex.id] || []).slice();
      if (logs.length < 2 || ex.bw) {
        // Still count volume / sessions even for bodyweight + sparse exercises
        logs.forEach(l => {
          if (logDate(l) >= start) {
            workoutDays.add(l.date.slice(0, 10));
            totalVolumeInWindow += (l.weight || 0) * (l.reps || 0);
          }
        });
        return;
      }
      const inWin  = logs.filter(l => logDate(l) >= start);
      const before = logs.filter(l => logDate(l) < start);
      inWin.forEach(l => {
        workoutDays.add(l.date.slice(0, 10));
        totalVolumeInWindow += (l.weight || 0) * (l.reps || 0);
      });
      if (!inWin.length || !before.length) return;
      const avg = arr => arr.reduce((s, l) => s + estimate1RM(l.weight, l.reps), 0) / arr.length;
      const a = avg(before), b = avg(inWin);
      if (a <= 0) return;
      strengthRatios.push(b / a);
    });
    const strengthDelta = strengthRatios.length
      ? (strengthRatios.reduce((s, r) => s + r, 0) / strengthRatios.length) - 1
      : 0;
    // Frequency factor: 4+ training days/week = full credit, fewer = penalty.
    // Volume factor: moderate cap so a single huge day doesn't game the score.
    const sessionsPerWeek = (workoutDays.size / actualDays) * 7;
    const frequencyFactor = Math.max(0.4, Math.min(1.2, sessionsPerWeek / 4));

    // Max muscle gain rate per week (kg). Convert to lb if user's units are lb.
    const yt = CONFIG.composition.yearsTraining || 1;
    let maxMuscleKgPerWeek;
    if (yt <= 1) maxMuscleKgPerWeek = 0.45;
    else if (yt === 2) maxMuscleKgPerWeek = 0.23;
    else maxMuscleKgPerWeek = 0.11;
    const unitConv = (state.units === 'lb') ? 2.20462 : 1;
    const maxMusclePerWeek = maxMuscleKgPerWeek * unitConv;

    // Estimated muscle: scale by strength gain (capped between 0.5x and 1.5x)
    // AND by training frequency (you can't build muscle you didn't stimulate).
    const strengthBoost = Math.max(0.5, Math.min(1.5, 1 + strengthDelta * 4));
    let estMuscle = maxMusclePerWeek * weeks * strengthBoost * frequencyFactor;

    let estFat;
    let headlineCls = '';
    let headline = '';
    if (weightDelta > 0) {
      // Surplus: split between muscle and fat. Cap muscle at the weight gained.
      estMuscle = Math.min(estMuscle, weightDelta);
      estFat = Math.max(0, weightDelta - estMuscle);
      const musclePct = estMuscle / weightDelta;
      if (musclePct >= 0.6 && strengthDelta > 0) {
        headlineCls = 'good';
        headline = '+' + weightDelta.toFixed(1) + ' ' + state.units + ' · surtout du muscle, force en hausse.';
      } else if (musclePct >= 0.35) {
        headlineCls = 'warn';
        headline = '+' + weightDelta.toFixed(1) + ' ' + state.units + ' · mixte : surveille les calories ou charge plus.';
      } else {
        headlineCls = 'bad';
        headline = '+' + weightDelta.toFixed(1) + ' ' + state.units + ' · surtout du gras, force stable : baisse les calories.';
      }
    } else {
      // Deficit: assume fat first, only credit muscle loss if strength dropped.
      const wDown = Math.abs(weightDelta);
      if (strengthDelta >= 0) {
        // Strength preserved or up → all fat lost, slight muscle gain
        estMuscle = Math.min(maxMusclePerWeek * weeks * 0.3, 0.5);
        estFat = wDown + estMuscle;
        headlineCls = 'good';
        headline = '−' + wDown.toFixed(1) + ' ' + state.units + ' · force stable, le gras baisse.';
      } else {
        // Strength dropped → some muscle loss
        const lossPct = Math.min(0.4, Math.abs(strengthDelta) * 2);
        estMuscle = -wDown * lossPct;
        estFat = -(wDown + estMuscle);
        headlineCls = 'warn';
        headline = '−' + wDown.toFixed(1) + ' ' + state.units + ' · force en baisse, muscle peut-être en perte.';
      }
    }

    // Render
    compEl.classList.remove('hidden');
    $('wtCompWindow').textContent = 'last ' + actualDays + 'd';
    const headlineEl = $('wtCompHeadline');
    headlineEl.textContent = headline;
    headlineEl.className = 'wt-comp-headline ' + headlineCls;

    // Bars
    const totalAbs = Math.abs(estMuscle) + Math.abs(estFat) || 1;
    const musclePct = (Math.abs(estMuscle) / totalAbs) * 100;
    const fatPct = (Math.abs(estFat) / totalAbs) * 100;
    $('wtCompBars').innerHTML =
      '<div class="wt-comp-bar muscle" style="width:' + musclePct.toFixed(1) + '%"></div>' +
      '<div class="wt-comp-bar fat" style="width:' + fatPct.toFixed(1) + '%"></div>';

    // Foot line — strength + training frequency (so you can see why the
    // muscle estimate is what it is).
    const sd = strengthDelta * 100;
    const sdStr = (sd >= 0 ? '+' : '') + sd.toFixed(1) + '%';
    const muscleSign = estMuscle >= 0 ? '+' : '';
    const fatSign = estFat >= 0 ? '+' : '';
    const freqStr = sessionsPerWeek.toFixed(1) + ' séances/sem.';
    $('wtCompFoot').textContent =
      '~' + muscleSign + estMuscle.toFixed(1) + ' ' + state.units + ' de muscle · '
      + '~' + fatSign + estFat.toFixed(1) + ' ' + state.units + ' de gras · '
      + 'force ' + sdStr
      + ' · ' + freqStr
      + (strengthRatios.length ? '' : ' (no lift data)');
  }

  // Wire weight UI
  $('wtSaveBtn').addEventListener('click', () => {
    const v = parseFloat($('wtInput').value);
    if (isNaN(v) || v <= 0) return;
    wtSaveEntry(v);
  });
  $('wtInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('wtSaveBtn').click();
  });
  $('wtEditBtn').addEventListener('click', () => {
    $('wtLocked').classList.add('hidden');
    $('wtInputRow').classList.remove('hidden');
    const todayEntry = wtEntries.find(e => e.dateKey === wtDateKey(TZ.nowLocal()));
    if (todayEntry) $('wtInput').value = todayEntry.weight.toFixed(1);
    $('wtInput').focus(); $('wtInput').select();
  });

  // ============================================================
  // PROGRESS PHOTOS
  // ============================================================
  let photos = [];  // loaded in initState() from Supabase Storage

  // Downscale a dataURL to a max longest-side dimension and re-encode as
  // JPEG before uploading to Supabase Storage.
  function compressPhotoDataUrl(dataUrl, maxDim, quality) {
    maxDim = maxDim || 1080;
    quality = quality == null ? 0.75 : quality;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) { h = Math.round(h * (maxDim / w)); w = maxDim; }
          else { w = Math.round(w * (maxDim / h)); h = maxDim; }
        }
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        try { resolve(c.toDataURL('image/jpeg', quality)); }
        catch { resolve(dataUrl); }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }
  function photoFmtDate(key) {
    const d = wtParseKey(key);
    const mons = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
    return d.getDate() + ' ' + mons[d.getMonth()];
  }
  function photoCurrentWeight() {
    const last = wtEntries[wtEntries.length - 1];
    return last ? (last.weight.toFixed(1) + ' ' + state.units) : '—';
  }
  function photosRender() {
    const grid = $('wtPhotoGrid');
    if (!photos.length) {
      grid.innerHTML = '<div class="wt-photo-empty">Aucune photo pour l’instant</div>';
    } else {
      grid.innerHTML = photos.map(p =>
        '<button class="wt-photo-card" data-id="' + p.id + '" type="button">' +
          '<img src="' + (p.signedUrl || p.dataUrl || '') + '" alt="">' +
          '<div class="wt-photo-overlay"></div>' +
          '<div class="wt-photo-meta">' +
            '<span class="wt-photo-date">' + photoFmtDate(p.dateKey) + '</span>' +
            '<span class="wt-photo-weight">' + (p.weight || '—') + '</span>' +
          '</div>' +
        '</button>'
      ).join('');
      grid.querySelectorAll('.wt-photo-card').forEach(card => {
        card.addEventListener('click', () => openPhoto(card.dataset.id));
      });
    }
    if (!photos.length) $('wtProgressCount').textContent = '0 photos';
    else if (photos.length === 1) $('wtProgressCount').textContent = '1 photo · ' + photoFmtDate(photos[0].dateKey);
    else $('wtProgressCount').textContent = photos.length + ' photos · latest ' + photoFmtDate(photos[0].dateKey);
  }
  async function photosAdd(dataUrl) {
    let compressed = dataUrl;
    try { compressed = await compressPhotoDataUrl(dataUrl); } catch {}
    // Convert dataURL to File for Supabase Storage upload
    const blob = await fetch(compressed).then(r => r.blob());
    const file = new File([blob], 'photo.jpg', { type: 'image/jpeg' });
    const dateStr = wtDateKey(TZ.nowLocal());
    try {
      const uploaded = await GymData.uploadPhoto(dateStr, file);
      const entry = {
        id: uploaded.path,
        signedUrl: uploaded.signedUrl,
        storage_path: uploaded.path,
        dateKey: dateStr,
        date: dateStr,
        weight: photoCurrentWeight()
      };
      photos.unshift(entry);
      photosRender();
    } catch (e) {
      alert('Envoi de la photo impossible : ' + (e.message || e));
    }
  }
  async function fileToPhoto(file) {
    const dateStr = wtDateKey(TZ.nowLocal());
    try {
      const uploaded = await GymData.uploadPhoto(dateStr, file);
      const entry = {
        id: uploaded.path,
        signedUrl: uploaded.signedUrl,
        storage_path: uploaded.path,
        dateKey: dateStr,
        date: dateStr,
        weight: photoCurrentWeight()
      };
      photos.unshift(entry);
      photosRender();
    } catch (e) {
      alert('Envoi de la photo impossible : ' + (e.message || e));
    }
  }

  $('wtProgressLink').addEventListener('click', () => {
    photosRender();
    $('wtOverlay').classList.add('is-open');
    document.body.style.overflow = 'hidden';
  });
  $('wtBack').addEventListener('click', () => {
    $('wtOverlay').classList.remove('is-open');
    document.body.style.overflow = '';
  });

  // Take Photo: try in-browser camera, fall back to file input
  let camStream = null;
  let camFacing = 'environment';
  async function openCam() {
    $('wtCam').classList.add('is-open');
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: camFacing } }, audio: false
      });
      $('wtCamVideo').srcObject = camStream;
    } catch (e) {
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        $('wtCamVideo').srcObject = camStream;
      } catch (e2) {
        closeCam();
        alert('Appareil photo indisponible. Choisis une photo existante.');
        throw e2;
      }
    }
  }
  function closeCam() {
    if (camStream) { camStream.getTracks().forEach(t => t.stop()); camStream = null; }
    $('wtCamVideo').srcObject = null;
    $('wtCam').classList.remove('is-open');
  }
  $('wtTakePhotoBtn').addEventListener('click', async () => {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try { await openCam(); return; } catch (e) {}
    }
    $('wtFileCamera').click();
  });
  $('wtFileCamera').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) fileToPhoto(f).catch(console.error);
    e.target.value = '';
  });
  $('wtFromLibraryBtn').addEventListener('click', () => $('wtFileLibrary').click());
  $('wtFileLibrary').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) fileToPhoto(f).catch(console.error);
    e.target.value = '';
  });
  $('wtCamCancel').addEventListener('click', closeCam);
  $('wtCamFlip').addEventListener('click', async () => {
    camFacing = camFacing === 'environment' ? 'user' : 'environment';
    if (camStream) camStream.getTracks().forEach(t => t.stop());
    try { await openCam(); } catch (e) {}
  });
  $('wtCamShutter').addEventListener('click', () => {
    const video = $('wtCamVideo'), canvas = $('wtCamCanvas');
    if (!video.videoWidth) return;
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    closeCam();
    photosAdd(dataUrl).catch(console.error);
  });

  // Photo viewer
  let activePhotoId = null;
  let comparePhotoId = null;       // the OTHER photo being compared to
  let pvDeleteConfirm = false;
  function openPhoto(id) {
    const p = photos.find(x => x.id === id);
    if (!p) return;
    activePhotoId = id;
    $('wtViewerImg').src = p.signedUrl || p.dataUrl || '';
    $('wtViewerDate').textContent = photoFmtDate(p.dateKey).toUpperCase();
    $('wtViewerWeight').textContent = p.weight || '—';
    $('wtViewer').dataset.mode = 'single';
    $('wtViewer').classList.add('is-open');
    pvDeleteConfirm = false;
    $('wtViewerDelete').textContent = 'Supprimer';
    $('wtViewerDelete').classList.remove('is-confirm');
    // Disable Compare button if there's no other photo to compare against
    $('wtViewerCompare').disabled = photos.length < 2;
    $('wtViewerCompare').style.opacity = photos.length < 2 ? '0.4' : '';
  }
  function closePhoto() {
    $('wtViewer').classList.remove('is-open');
    $('wtViewer').dataset.mode = 'single';
    activePhotoId = null;
    comparePhotoId = null;
  }

  // Pull a number out of "162.0 lbs" / "73.5 kg" / "—"
  function parseWeightStr(w) {
    if (!w) return null;
    const m = String(w).match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }
  // Format a delta with arrow + sign
  function fmtDelta(diff, units) {
    if (diff == null) return '';
    if (Math.abs(diff) < 0.05) return '· no change';
    const sign = diff > 0 ? '+' : '−';
    return '· ' + sign + Math.abs(diff).toFixed(1) + ' ' + units;
  }

  // Pick the "compare to" photo for a given active id. Default: the most
  // recent photo BEFORE the active one (older → time-progress comparison).
  // Falls back to the most recent newer photo if active is the oldest.
  function defaultCompareFor(activeId) {
    const idx = photos.findIndex(p => p.id === activeId);
    if (idx === -1) return null;
    if (photos[idx + 1]) return photos[idx + 1].id;        // photos are stored newest-first
    if (photos[idx - 1]) return photos[idx - 1].id;
    return null;
  }

  function openCompare(activeId, otherId) {
    const A = photos.find(p => p.id === activeId);
    const B = photos.find(p => p.id === otherId);
    if (!A || !B) return;
    activePhotoId = activeId;
    comparePhotoId = otherId;
    $('wtCmpImgA').src = A.signedUrl || A.dataUrl || '';
    $('wtCmpImgB').src = B.signedUrl || B.dataUrl || '';
    $('wtCmpMetaA').textContent = photoFmtDate(A.dateKey) + ' · ' + (A.weight || '—');
    $('wtCmpMetaB').textContent = photoFmtDate(B.dateKey) + ' · ' + (B.weight || '—');
    // Headline — date arrow + weight delta
    const wA = parseWeightStr(A.weight);
    const wB = parseWeightStr(B.weight);
    const headEl = $('wtCompareHeadline');
    let cls = 'flat', headline = photoFmtDate(A.dateKey) + ' → ' + photoFmtDate(B.dateKey);
    if (wA != null && wB != null) {
      const diff = wA - wB; // active vs comparison
      headline += ' ' + fmtDelta(diff, state.units);
      if (Math.abs(diff) < 0.05) cls = 'flat';
      else if (diff > 0) cls = 'up';
      else cls = 'down';
    }
    headEl.textContent = headline;
    headEl.className = 'wt-compare-headline ' + cls;
    $('wtViewer').dataset.mode = 'compare';
    $('wtViewer').classList.add('is-open');
    pvDeleteConfirm = false;
    $('wtCompareDelete').textContent = 'Supprimer';
    $('wtCompareDelete').classList.remove('is-confirm');
  }

  function cycleCompareTarget() {
    if (!activePhotoId) return;
    const others = photos.filter(p => p.id !== activePhotoId);
    if (!others.length) return;
    const curIdx = others.findIndex(p => p.id === comparePhotoId);
    const nextIdx = (curIdx + 1) % others.length;
    openCompare(activePhotoId, others[nextIdx].id);
  }

  function deleteActivePhoto(deleteBtn) {
    if (!activePhotoId) return;
    if (!pvDeleteConfirm) {
      pvDeleteConfirm = true;
      deleteBtn.textContent = 'Confirmer la suppression ?';
      deleteBtn.classList.add('is-confirm');
      setTimeout(() => {
        pvDeleteConfirm = false;
        deleteBtn.textContent = 'Supprimer';
        deleteBtn.classList.remove('is-confirm');
      }, 3000);
      return;
    }
    const toDelete = photos.find(p => p.id === activePhotoId);
    photos = photos.filter(p => p.id !== activePhotoId);
    if (toDelete) GymData.deletePhoto(toDelete.id, toDelete.storage_path || toDelete.id).catch(console.error);
    photosRender();
    closePhoto();
  }

  $('wtViewerClose').addEventListener('click', closePhoto);
  $('wtCompareClose').addEventListener('click', closePhoto);
  $('wtViewerDelete').addEventListener('click', () => deleteActivePhoto($('wtViewerDelete')));
  $('wtCompareDelete').addEventListener('click', () => deleteActivePhoto($('wtCompareDelete')));
  $('wtViewerCompare').addEventListener('click', () => {
    if (!activePhotoId) return;
    const otherId = defaultCompareFor(activePhotoId);
    if (!otherId) { alert('Il faut une autre photo pour comparer.'); return; }
    openCompare(activePhotoId, otherId);
  });
  $('wtCompareBack').addEventListener('click', () => {
    if (activePhotoId) {
      $('wtViewer').dataset.mode = 'single';
    } else {
      closePhoto();
    }
  });
  // Tap the right-hand "other" photo to cycle through different comparison targets
  $('wtCmpSideB').addEventListener('click', cycleCompareTarget);

  // ============================================================
  // ASYNC INIT — load all data from Supabase, then boot
  // ============================================================
  async function initState() {
    const [gymProfile, splitData, exercises, allLogs, doneDaysData, weights, photoData] = await Promise.all([
      GymData.loadGymProfile(),
      GymData.loadSplitRotation(),
      GymData.loadExercises(),
      GymData.loadAllLogs(),
      GymData.loadDoneDays(),
      GymData.loadWeights(),
      GymData.loadPhotos()
    ]);

    // Load config (gyms, days) from localStorage; exercises/logs from Supabase
    const cfg = loadConfig();
    state = normalize({
      units: gymProfile ? gymProfile.units : undefined,
      gyms: cfg ? cfg.gyms : undefined,
      days: cfg ? cfg.days : undefined,
      splitRotation: splitData ? splitData.rotation : undefined,
      splitAnchor: splitData ? splitData.anchor : undefined,
      logs: {}
    });

    // Exercises from Supabase (UUIDs as IDs)
    if (exercises.length) {
      state.exercises = exercises;
    } else {
      // First run: seed defaults
      const defaults = buildDefaultExercises().map(e => ({ name: e.name, gym: e.gym, day: e.day, bw: e.bw || false, startWeight: e.startWeight || 0, repMin: e.repMin || 5, repMax: e.repMax || 8, step: e.step || 2.5 }));
      state.exercises = await GymData.seedExercises(defaults);
    }

    // Convert Supabase logs format {[exId]: [{date, sets}]} to flat array {[exId]: [{date, weight, reps}]}
    Object.entries(allLogs).forEach(([exId, entries]) => {
      state.logs[exId] = [];
      entries.forEach(({ date, sets }) => {
        (sets || []).forEach(s => {
          state.logs[exId].push(logFromSet(s, date));
        });
      });
      state.logs[exId].sort((a, b) => new Date(a.date) - new Date(b.date));
    });

    doneDays = doneDaysData;

    // Weight entries: [{dateKey, weight}]
    wtEntries = (weights || []).map(w => ({ dateKey: w.date, weight: w.weight }))
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

    // Photos from Supabase Storage
    photos = (photoData || []).map(p => ({
      id: p.id,
      signedUrl: p.signedUrl,
      storage_path: p.storage_path,
      dateKey: p.date,
      date: p.date,
      weight: null
    }));
  }

  // ============================================================
  // BOOT
  // ============================================================
  await initState();
  syncGymUnitToggle();
  renderAll();
  wtRender();
  photosRender();

  GymData.subscribeExerciseLogs(() => {
    GymData.loadAllLogs().then(allLogs => {
      Object.entries(allLogs).forEach(([exId, entries]) => {
        state.logs[exId] = [];
        entries.forEach(({ date, sets }) => {
          (sets || []).forEach(s => {
            state.logs[exId].push(logFromSet(s, date));
          });
        });
        state.logs[exId].sort((a, b) => new Date(a.date) - new Date(b.date));
      });
      renderAll();
    }).catch(console.error);
  });


  // ── Gym tab system ────────────────────────────────────────────

  function switchGymTab(name, animate) {
    localStorage.setItem('gym:active_tab', name);
    document.querySelectorAll('.gym-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('[data-gym-panel]').forEach(p => {
      p.hidden = p.dataset.gymPanel !== name;
      if (!p.hidden && animate) { p.classList.remove('tab-slide-in'); void p.offsetWidth; p.classList.add('tab-slide-in'); }
    });
    if (name === 'stretching') initStretchingTab();
    if (name === 'running') initRunningTab();
    if (name === 'swimming') initSwimTab().catch(console.error);
  }

  function switchStrengthTab(name, animate) {
    localStorage.setItem('gym:strength_tab', name);
    document.querySelectorAll('.strength-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('[data-strength-panel]').forEach(p => {
      p.hidden = p.dataset.strengthPanel !== name;
      if (!p.hidden && animate) { p.classList.remove('tab-slide-in'); void p.offsetWidth; p.classList.add('tab-slide-in'); }
    });
  }

  // Running state — ALL declared before initGymTabs() fires to avoid TDZ errors
  let _runMod = null;
  let _runInit = false;
  let _runShoes = [];
  let _runRoutes = [];
  let _runSplits = [];
  let _runSaving = false;
  let _runToastTimer = null;
  // History state
  let _runHistInitDone = false;
  let _rhSessions = [];
  let _rhOffset = 0;
  const RH_PAGE = 20;
  // Analytics state
  let _ranInitDone = false;
  // Races state
  let _raceInitDone = false;
  let _races = [];
  // Shoes state
  let _shoeInitDone = false;
  // Routes state
  let _routeInitDone = false;
  // Constants used synchronously — must be before initGymTabs()
  const EFFORT_LABELS = ['','Recovery','Very easy','Easy','Moderate','Moderate','Comfortably hard','Hard','Very hard','Near max','All-out'];
  // Cardio (natation + intervalles running) — état déclaré AVANT initGymTabs() (TDZ)
  let _cdoMod = null;
  let _swimInit = false;
  let _swimBlocks = [];
  let _swimSessions = [];
  let _swimMetric = 'distance';
  let _swimSaving = false;
  let _cdoWeightKg = null;
  let _runKind = 'free';
  let _runIntervals = [];
  let _runProgMetric = 'distance';
  let _runCardioInit = false;
  const DONUT_COLORS  = { easy:'#3DD0FF', long:'#3DD0FF', tempo:'#FF8A6E', threshold:'#FF8A6E', intervals:'#6B93FF', recovery:'#ffffff', race:'#FF8A6E', fartlek:'#FF8A6E', hill_repeats:'#6B93FF', incline_walk:'#3DD0FF' };


  async function loadActiveBanner() {
    try {
      const { getActiveProgram } = await import('../programs-data.js');
      const active = await getActiveProgram();
      const banner = document.getElementById('gymActiveBanner');
      if (!active || !active.program) { banner.classList.add('hidden'); return; }
      banner.classList.remove('hidden');
      document.getElementById('gymBannerLabel').textContent =
        [active.activeRecord.current_week && 'Semaine ' + active.activeRecord.current_week, active.program.duration_weeks && 'sur ' + active.program.duration_weeks].filter(Boolean).join(' ') || 'Programme actif';
      document.getElementById('gymBannerName').textContent = active.program.name;
      const startBtn = document.getElementById('gymStartWorkoutBtn');
      startBtn.style.opacity = '';
      if (active.todaySession) {
        document.getElementById('gymBannerSession').textContent = 'Aujourd’hui · ' + active.todaySession.name;
        startBtn.textContent = 'Commencer';
        startBtn.disabled = false;
        startBtn.onclick = () => openWorkoutPlayer(active.program.id, active.todaySession.id, active.todaySession.name, active.todaySession.exercises || []);
      } else if (active.todaySchedule && active.todaySchedule.rest_label) {
        document.getElementById('gymBannerSession').textContent = 'Aujourd’hui · ' + active.todaySchedule.rest_label;
        startBtn.textContent = 'Repos';
        startBtn.disabled = true;
        startBtn.style.opacity = '0.5';
        startBtn.onclick = null;
      } else {
        document.getElementById('gymBannerSession').textContent = 'Pas de séance prévue aujourd’hui';
        startBtn.textContent = 'Browse Programs';
        startBtn.disabled = false;
        startBtn.onclick = () => switchStrengthTab('programs');
      }
    } catch(e) { console.error('Active banner error:', e); }
  }
  loadActiveBanner();


  // ── Programs panel ────────────────────────────────────────────

  let _progInited = false;
  let _progMod = null;
  const _progState = { view: 'discover', goal: '', level: '', sort: '', selectedId: null, editingProg: null, _fromMine: false };

  async function getProgMod() {
    if (!_progMod) _progMod = await import('../programs-data.js');
    return _progMod;
  }

  function showProgView(view) {
    _progState.view = view;
    ['discover','mine','detail','editor'].forEach(v => {
      const el = document.getElementById('progView' + v.charAt(0).toUpperCase() + v.slice(1));
      if (el) el.hidden = v !== view;
    });
  }

  function escHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function goalEmoji(goal) {
    return {strength:'🏋️',hypertrophy:'💪',cutting:'🔥',recomp:'⚖️',endurance:'🏃',general:'⚡'}[goal]||'🎯';
  }

  async function initPrograms() {
    if (_progInited) return;
    _progInited = true;

    document.getElementById('progTogDiscover').addEventListener('click', () => {
      document.getElementById('progTogDiscover').classList.add('active');
      document.getElementById('progTogMine').classList.remove('active');
      showProgView('discover');
      loadProgGrid();
    });
    document.getElementById('progTogMine').addEventListener('click', () => {
      document.getElementById('progTogMine').classList.add('active');
      document.getElementById('progTogDiscover').classList.remove('active');
      showProgView('mine');
      loadMineList();
    });
    document.getElementById('progGoalFilters').addEventListener('click', e => {
      const btn = e.target.closest('.prog-chip[data-goal]');
      if (!btn) return;
      document.querySelectorAll('#progGoalFilters .prog-chip').forEach(b => b.classList.toggle('active', b === btn));
      _progState.goal = btn.dataset.goal;
      loadProgGrid();
    });
    document.getElementById('progLevelFilters').addEventListener('click', e => {
      const btn = e.target.closest('.prog-chip[data-level]');
      if (!btn) return;
      document.querySelectorAll('#progLevelFilters .prog-chip').forEach(b => b.classList.toggle('active', b === btn));
      _progState.level = btn.dataset.level;
      loadProgGrid();
    });
    document.querySelectorAll('.prog-sort-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.prog-sort-btn').forEach(b => b.classList.toggle('active', b === btn));
        _progState.sort = btn.dataset.sort;
        loadProgGrid();
      });
    });
    let _searchTimer;
    document.getElementById('progSearch').addEventListener('input', () => {
      clearTimeout(_searchTimer);
      _searchTimer = setTimeout(loadProgGrid, 350);
    });
    document.getElementById('progDetailBack').addEventListener('click', () => {
      if (_progState._fromMine) { showProgView('mine'); loadMineList(); }
      else showProgView('discover');
    });
    document.getElementById('progEditorBack').addEventListener('click', () => {
      showProgView('mine');
      loadMineList();
    });
    document.getElementById('progCreateBtn').addEventListener('click', () => openEditor(null));
    document.getElementById('peProgSaveBtn').addEventListener('click', saveEditorProgram);
    document.getElementById('peAddSessBtn').addEventListener('click', () => openSessEditor(null, _progState.editingProg));
    // session editor overlay close
    document.getElementById('progSessEditorClose').addEventListener('click', closeSessEditor);
    document.getElementById('progSessSaveBtn').addEventListener('click', saveSessEditor);
    document.getElementById('pse-add-ex-btn').addEventListener('click', addExerciseFromForm);

    loadProgGrid();
  }

  async function loadProgGrid() {
    const grid = document.getElementById('progGrid');
    grid.innerHTML = '<div class="prog-loading">Chargement…</div>';
    try {
      const { loadPublicPrograms } = await getProgMod();
      let programs = await loadPublicPrograms({
        goal: _progState.goal || undefined,
        level: _progState.level || undefined,
        sortBy: _progState.sort || undefined,
      });
      const q = (document.getElementById('progSearch').value || '').trim().toLowerCase();
      if (q) programs = programs.filter(p => (p.name||'').toLowerCase().includes(q) || (p.description||'').toLowerCase().includes(q));
      if (!programs.length) { grid.innerHTML = '<div class="prog-empty">Aucun programme trouvé.</div>'; return; }
      grid.innerHTML = programs.map(renderProgCard).join('');
      grid.querySelectorAll('.prog-card').forEach(card => {
        card.addEventListener('click', () => { _progState._fromMine = false; showProgDetail(card.dataset.id); });
      });
    } catch(e) {
      grid.innerHTML = '<div class="prog-empty">Les programmes n’ont pas pu être chargés.</div>';
      console.error(e);
    }
  }

  function renderProgCard(p) {
    const gc = {strength:'#3DD0FF',hypertrophy:'#93c5fd',cutting:'#fcd34d',recomp:'#f9a8d4',endurance:'#6B93FF',general:'#94a3b8'};
    const cover = p.cover_image_url
      ? `<img class="prog-card-cover" src="${escHtml(p.cover_image_url)}" alt="" loading="lazy">`
      : `<div class="prog-card-cover-ph" style="background:linear-gradient(135deg,${gc[p.goal]||'#374151'}18,${gc[p.goal]||'#374151'}38)">${goalEmoji(p.goal)}</div>`;
    return `<div class="prog-card" data-id="${p.id}">
      ${cover}
      <div class="prog-card-body">
        <div class="prog-card-meta">
          ${p.is_official?'<span class="prog-badge prog-badge-official">Officiel</span>':''}
          ${p.goal?`<span class="prog-badge" style="color:${gc[p.goal]||'var(--text-3)'}">${p.goal.toUpperCase()}</span>`:''}
          ${p.level?`<span class="prog-badge">${p.level.toUpperCase()}</span>`:''}
        </div>
        <div class="prog-card-name">${escHtml(p.name)}</div>
        ${p.description?`<div class="prog-card-desc">${escHtml(p.description)}</div>`:''}
        <div class="prog-card-stats">
          ${p.duration_weeks?`<span>${p.duration_weeks}W</span>`:''}
          <span>${p.rating_avg?'⭐ '+Number(p.rating_avg).toFixed(1):'—'}</span>
          ${p.copy_count?`<span>${p.copy_count}</span>`:''}
        </div>
      </div>
    </div>`;
  }

  async function showProgDetail(programId) {
    _progState.selectedId = programId;
    showProgView('detail');
    const content = document.getElementById('progDetailContent');
    content.innerHTML = '<div class="prog-loading">Chargement…</div>';
    try {
      const { loadProgramFull, loadRatings } = await getProgMod();
      const [{ program: p, sessions, schedule }, ratings] = await Promise.all([
        loadProgramFull(programId),
        loadRatings(programId),
      ]);
      content.innerHTML = renderProgDetail(p, sessions, schedule, ratings);
      content.querySelector('.prog-detail-copy')?.addEventListener('click', e => copyProgram(programId, e.currentTarget));
      content.querySelector('.prog-detail-setactive')?.addEventListener('click', e => setProgActive(programId, e.currentTarget));
      content.querySelector('.prog-detail-edit')?.addEventListener('click', () => openEditor(p));
      content.querySelectorAll('.prog-sess-start').forEach(btn => {
        btn.addEventListener('click', () => {
          const sess = sessions.find(s => s.id === btn.dataset.sessId);
          if (sess) openWorkoutPlayer(programId, sess.id, sess.name, sess.exercises || []);
        });
      });
      content.querySelectorAll('.prog-sess-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
          const body = btn.closest('.prog-sess-item').querySelector('.prog-sess-body');
          body.hidden = !body.hidden;
          btn.textContent = body.hidden ? '▸' : '▾';
        });
      });
    } catch(e) {
      content.innerHTML = '<div class="prog-empty">Chargement impossible.</div>';
      console.error(e);
    }
  }

  function renderProgDetail(p, sessions, schedule, ratings) {
    const gc = {strength:'#3DD0FF',hypertrophy:'#93c5fd',cutting:'#fcd34d',recomp:'#f9a8d4',endurance:'#6B93FF',general:'#94a3b8'};
    const days = ['MON','TUE','WED','THU','FRI','SAT','SUN'];
    const schedMini = days.map((d, i) => {
      const s = schedule.find(x => x.day_of_week === i);
      let label = '—', cls = 'empty', tip = '';
      if (s && s.session_id) {
        const sess = sessions.find(x => x.id === s.session_id);
        label = sess ? sess.name.replace(/^SÉANCE\s*\d+\s*[:\-–]?\s*/i,'').split(' ').slice(0,2).join(' ') || sess.name.substring(0,8) : '?';
        cls = 'active'; tip = sess ? sess.name : '';
      } else if (s && s.rest_label) { label = 'Repos'; cls = 'rest'; tip = s.rest_label; }
      return `<div class="prog-sched-day" title="${escHtml(tip)}"><div class="prog-sched-d">${d}</div><div class="prog-sched-s ${cls}">${escHtml(label.substring(0,9))}</div></div>`;
    }).join('');

    const sessHTML = sessions.map(s => {
      const exHTML = (s.exercises||[]).map(ex => `
        <div class="prog-ex-row">
          ${ex.is_superset?'<span class="prog-ex-tag ss">SS</span>':''}
          <div class="prog-ex-info">
            <div class="prog-ex-name">${escHtml(ex.name)}</div>
            <div class="prog-ex-target">${ex.target_sets} × ${ex.target_reps} · ${ex.rest_sec}s</div>
            ${ex.technique?`<div class="prog-ex-tech">${escHtml(ex.technique)}</div>`:''}
          </div>
        </div>`).join('');
      return `<div class="prog-sess-item">
        <div class="prog-sess-hd"><button class="prog-sess-toggle">▸</button><span class="prog-sess-name">${escHtml(s.name)}</span><span class="prog-sess-ct">${(s.exercises||[]).length} ex</span><button class="prog-sess-start" data-sess-id="${s.id}">▶ Commencer</button></div>
        <div class="prog-sess-body" hidden>${exHTML||'<div class="prog-empty" style="padding:10px">Aucun exercice.</div>'}</div>
      </div>`;
    }).join('');

    const ratingHTML = ratings.length
      ? ratings.slice(0,5).map(r=>`<div class="prog-rating-row"><span class="prog-rating-stars">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}</span><span class="prog-rating-comment">${escHtml(r.comment||'')}</span></div>`).join('')
      : '<div class="prog-empty">Aucune note.</div>';

    const copyBtn = `<button class="prog-action-btn prog-detail-copy">Copy</button>`;
    const activeBtn = `<button class="prog-action-btn prog-detail-setactive">▶ Activer</button>`;
    const editBtn = p.is_official ? '' : `<button class="prog-action-btn prog-detail-edit">Modifier</button>`;

    return `<div class="prog-detail-head">
      ${p.cover_image_url?`<img class="prog-detail-cover" src="${escHtml(p.cover_image_url)}" alt="">`:''}
      <div class="prog-detail-meta">
        ${p.is_official?'<span class="prog-badge prog-badge-official">Officiel</span>':''}
        ${p.goal?`<span class="prog-badge" style="color:${gc[p.goal]||'var(--text-3)'}">${p.goal.toUpperCase()}</span>`:''}
        ${p.level?`<span class="prog-badge">${p.level.toUpperCase()}</span>`:''}
        ${p.duration_weeks?`<span class="prog-badge">${p.duration_weeks}W</span>`:''}
      </div>
      <h2 class="prog-detail-name">${escHtml(p.name)}</h2>
      ${p.description?`<p class="prog-detail-desc">${escHtml(p.description)}</p>`:''}
      <div class="prog-detail-actions">${copyBtn}${activeBtn}${editBtn}</div>
    </div>
    <div class="prog-section-label">Semaine type</div>
    <div class="prog-sched-mini">${schedMini}</div>
    <div class="prog-section-label">SESSIONS (${sessions.length})</div>
    <div class="prog-sess-list">${sessHTML||'<div class="prog-empty">Aucune séance.</div>'}</div>
    <div class="prog-section-label">Avis</div>
    <div class="prog-ratings-wrap">${ratingHTML}</div>`;
  }

  async function copyProgram(programId, btn) {
    btn.disabled = true; btn.textContent = 'Copying...';
    try {
      const { copyProgramToMine } = await getProgMod();
      await copyProgramToMine(programId);
      btn.textContent = '✓ Copied!';
      setTimeout(() => { btn.disabled = false; btn.textContent = 'Copy'; }, 2000);
    } catch(e) { btn.disabled = false; btn.textContent = 'Copy'; alert('Copie impossible : ' + e.message); }
  }

  async function setProgActive(programId, btn) {
    btn.disabled = true; btn.textContent = 'Setting...';
    try {
      const { setActiveProgram } = await getProgMod();
      await setActiveProgram(programId);
      btn.textContent = '✓ Actif';
      loadActiveBanner();
      setTimeout(() => { btn.disabled = false; btn.textContent = '▶ Activer'; }, 2000);
    } catch(e) { btn.disabled = false; btn.textContent = '▶ Activer'; alert('Échec : ' + e.message); }
  }

  async function loadMineList() {
    const list = document.getElementById('progMineList');
    list.innerHTML = '<div class="prog-loading">Chargement…</div>';
    try {
      const { loadMyPrograms } = await getProgMod();
      const programs = await loadMyPrograms();
      if (!programs.length) { list.innerHTML = '<div class="prog-empty">Aucun programme. Crée le premier.</div>'; return; }
      list.innerHTML = programs.map(p => `
        <div class="prog-mine-row">
          <div class="prog-mine-info">
            <div class="prog-mine-name">${escHtml(p.name)}</div>
            <div class="prog-mine-meta">${[p.duration_weeks?p.duration_weeks+'W':null, p.goal, p.is_public?'PUBLIC':'PRIVATE'].filter(Boolean).join(' · ')}</div>
          </div>
          <div class="prog-mine-actions">
            <button class="prog-mine-btn" data-action="view" data-id="${p.id}" title="View">👁</button>
            <button class="prog-mine-btn" data-action="setactive" data-id="${p.id}" title="Activer">▶</button>
            <button class="prog-mine-btn" data-action="edit" data-id="${p.id}" title="Modifier">✏️</button>
            <button class="prog-mine-btn danger" data-action="delete" data-id="${p.id}" title="Supprimer">🗑️</button>
          </div>
        </div>`).join('');
      list.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.id;
          if (btn.dataset.action === 'view') { _progState._fromMine = true; showProgDetail(id); }
          else if (btn.dataset.action === 'setactive') {
            btn.textContent = '...'; btn.disabled = true;
            try { const { setActiveProgram } = await getProgMod(); await setActiveProgram(id); loadActiveBanner(); } catch(e) { alert(e.message); }
            btn.textContent = '▶'; btn.disabled = false;
          } else if (btn.dataset.action === 'edit') {
            const { loadProgramFull } = await getProgMod();
            const { program } = await loadProgramFull(id);
            openEditor(program);
          } else if (btn.dataset.action === 'delete') {
            if (!confirm('Supprimer ce programme ?')) return;
            const { deleteProgram } = await getProgMod();
            await deleteProgram(id);
            loadMineList();
          }
        });
      });
    } catch(e) { list.innerHTML = '<div class="prog-empty">Chargement impossible.</div>'; console.error(e); }
  }

  // ── Editor ────────────────────────────────────────────────────

  function openEditor(program) {
    _progState.editingProg = program || null;
    showProgView('editor');
    document.getElementById('progEditorTitle').textContent = program ? 'Modifier le programme' : 'Nouveau programme';
    const p = program || {};
    document.getElementById('pe-name').value = p.name || '';
    document.getElementById('pe-desc').value = p.description || '';
    document.getElementById('pe-goal').value = p.goal || '';
    document.getElementById('pe-level').value = p.level || '';
    document.getElementById('pe-weeks').value = p.duration_weeks || 4;
    document.getElementById('pe-public').checked = p.is_public || false;
    document.getElementById('peSectSessions').style.display = program ? '' : 'none';
    if (program) refreshEditorSessions(program.id);
  }

  async function saveEditorProgram() {
    const name = document.getElementById('pe-name').value.trim();
    if (!name) { document.getElementById('pe-name').focus(); return; }
    const fields = {
      name,
      description: document.getElementById('pe-desc').value.trim() || null,
      goal: document.getElementById('pe-goal').value || null,
      level: document.getElementById('pe-level').value || null,
      duration_weeks: Number(document.getElementById('pe-weeks').value) || 4,
      is_public: document.getElementById('pe-public').checked,
    };
    const btn = document.getElementById('peProgSaveBtn');
    btn.disabled = true; btn.textContent = 'SAVING...';
    try {
      const { createProgram, updateProgram } = await getProgMod();
      let saved;
      if (_progState.editingProg) {
        saved = await updateProgram(_progState.editingProg.id, fields);
      } else {
        saved = await createProgram(fields);
      }
      _progState.editingProg = saved;
      document.getElementById('peSectSessions').style.display = '';
      await refreshEditorSessions(saved.id);
      btn.textContent = '✓ Enregistré';
      setTimeout(() => { btn.disabled = false; btn.textContent = 'Enregistrer le programme'; }, 1500);
    } catch(e) { btn.disabled = false; btn.textContent = 'Enregistrer le programme'; alert('Enregistrement impossible : ' + e.message); }
  }

  async function refreshEditorSessions(programId) {
    const { loadProgramFull } = await getProgMod();
    const { sessions, schedule } = await loadProgramFull(programId);
    const list = document.getElementById('peSessionsList');
    list.innerHTML = sessions.map(s => `
      <div class="pe-sess-row">
        <span class="pe-sess-name">${escHtml(s.name)}</span>
        <span class="pe-sess-ct">${(s.exercises||[]).length} ex</span>
        <div class="pe-sess-acts">
          <button class="prog-mine-btn" data-action="editsess" data-sess-id="${s.id}" data-prog-id="${programId}">Modifier</button>
          <button class="prog-mine-btn danger" data-action="delsess" data-sess-id="${s.id}">✕</button>
        </div>
      </div>`).join('') || '<div class="prog-empty" style="margin:8px 0">Aucune séance.</div>';
    list.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (btn.dataset.action === 'editsess') {
          const { loadProgramFull: lp } = await getProgMod();
          const { sessions: ss } = await lp(programId);
          const sess = ss.find(s => s.id === btn.dataset.sessId);
          openSessEditor(btn.dataset.sessId, programId, sess);
        } else if (btn.dataset.action === 'delsess') {
          if (!confirm('Supprimer cette séance ?')) return;
          const { deleteSession } = await getProgMod();
          await deleteSession(btn.dataset.sessId);
          refreshEditorSessions(programId);
        }
      });
    });
    renderEditorSchedule(programId, sessions, schedule);
  }

  async function renderEditorSchedule(programId, sessions, schedule) {
    const days = ['MON','TUE','WED','THU','FRI','SAT','SUN'];
    const sched = document.getElementById('peSchedule');
    sched.innerHTML = days.map((d, i) => {
      const s = schedule.find(x => x.day_of_week === i);
      const selId = s && s.session_id ? s.session_id : '';
      const restLabel = s && s.rest_label ? s.rest_label : '';
      const opts = sessions.map(sess => `<option value="${sess.id}" ${selId===sess.id?'selected':''}>${escHtml(sess.name)}</option>`).join('');
      return `<div class="pe-sched-row">
        <span class="pe-sched-day">${d}</span>
        <select class="pe-sched-sel" data-day="${i}" data-prog="${programId}">
          <option value="">— Repos —</option>${opts}
        </select>
        <input class="pe-sched-label" type="text" placeholder="Note de repos" value="${escHtml(restLabel)}" data-day="${i}" data-prog="${programId}"${selId?' style="display:none"':''}>
      </div>`;
    }).join('');
    sched.querySelectorAll('.pe-sched-sel').forEach(sel => {
      sel.addEventListener('change', async () => {
        const lbl = sched.querySelector(`.pe-sched-label[data-day="${sel.dataset.day}"]`);
        if (lbl) lbl.style.display = sel.value ? 'none' : '';
        const { setSchedule } = await getProgMod();
        await setSchedule(sel.dataset.prog, Number(sel.dataset.day), sel.value||null, lbl?lbl.value:null);
      });
    });
    sched.querySelectorAll('.pe-sched-label').forEach(inp => {
      inp.addEventListener('change', async () => {
        const sel = sched.querySelector(`.pe-sched-sel[data-day="${inp.dataset.day}"]`);
        const { setSchedule } = await getProgMod();
        await setSchedule(inp.dataset.prog, Number(inp.dataset.day), sel?(sel.value||null):null, inp.value||null);
      });
    });
  }

  // ── Session editor overlay ────────────────────────────────────

  function openSessEditor(sessId, programId, sessData) {
    const ov = document.getElementById('progSessEditorOverlay');
    ov.hidden = false;
    ov.dataset.sessId = sessId || '';
    ov.dataset.progId = programId || '';
    const s = sessData || {};
    document.getElementById('pse-name').value = s.name || '';
    document.getElementById('pse-warmup').value = s.warmup_note || '';
    document.getElementById('pse-rest').value = s.rest_between_exercises_sec || 120;
    document.getElementById('pse-notes').value = s.notes || '';
    document.getElementById('pse-ex-name').value = '';
    document.getElementById('pse-ex-sets').value = '4';
    document.getElementById('pse-ex-reps').value = '10';
    document.getElementById('pse-ex-rest').value = '90';
    document.getElementById('pse-ex-tech').value = '';
    if (sessId) { renderSessExList(sessId, s.exercises || []); }
    else { document.getElementById('pseExList').innerHTML = '<div class="prog-empty">Enregistre d’abord la séance pour ajouter des exercices.</div>'; }
  }

  function closeSessEditor() {
    document.getElementById('progSessEditorOverlay').hidden = true;
    const progId = document.getElementById('progSessEditorOverlay').dataset.progId;
    if (progId && _progState.editingProg) refreshEditorSessions(progId);
  }

  async function saveSessEditor() {
    const ov = document.getElementById('progSessEditorOverlay');
    const name = document.getElementById('pse-name').value.trim();
    if (!name) { document.getElementById('pse-name').focus(); return; }
    const fields = {
      name,
      warmup_note: document.getElementById('pse-warmup').value.trim() || null,
      rest_between_exercises_sec: Number(document.getElementById('pse-rest').value) || 120,
      notes: document.getElementById('pse-notes').value.trim() || null,
    };
    const btn = document.getElementById('progSessSaveBtn');
    btn.disabled = true; btn.textContent = 'SAVING...';
    try {
      const { addSession, updateSession } = await getProgMod();
      let saved;
      if (ov.dataset.sessId) { saved = await updateSession(ov.dataset.sessId, fields); }
      else { saved = await addSession(ov.dataset.progId, fields); ov.dataset.sessId = saved.id; }
      document.getElementById('pseExList').innerHTML = '<div class="prog-empty">Aucun exercice.</div>';
      btn.textContent = '✓ Enregistré';
      setTimeout(() => { btn.disabled = false; btn.textContent = 'Enregistrer la séance'; }, 1500);
    } catch(e) { btn.disabled = false; btn.textContent = 'Enregistrer la séance'; alert('Enregistrement impossible : ' + e.message); }
  }

  function renderSessExList(sessId, exercises) {
    const list = document.getElementById('pseExList');
    if (!exercises.length) { list.innerHTML = '<div class="prog-empty">Aucun exercice.</div>'; return; }
    list.innerHTML = exercises.map(ex => `
      <div class="pse-ex-row">
        <div class="pse-ex-name">${escHtml(ex.name)}${ex.is_superset?'<span class="prog-ex-tag ss" style="margin-left:5px">SS</span>':''}</div>
        <div class="pse-ex-target">${ex.target_sets}×${ex.target_reps} · ${ex.rest_sec}s</div>
        <div class="pse-ex-acts">
          <button class="prog-mine-btn danger" data-action="delex" data-ex-id="${ex.id}" data-sess-id="${sessId}">✕</button>
        </div>
      </div>`).join('');
    list.querySelectorAll('[data-action="delex"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Supprimer cet exercice ?')) return;
        const { deleteExercise, loadProgramFull } = await getProgMod();
        await deleteExercise(btn.dataset.exId);
        const progId = document.getElementById('progSessEditorOverlay').dataset.progId;
        const { sessions } = await loadProgramFull(progId);
        const sess = sessions.find(s => s.id === btn.dataset.sessId);
        renderSessExList(btn.dataset.sessId, sess ? (sess.exercises||[]) : []);
      });
    });
  }

  async function addExerciseFromForm() {
    const ov = document.getElementById('progSessEditorOverlay');
    const sessId = ov.dataset.sessId;
    if (!sessId) { alert('Enregistre d’abord la séance.'); return; }
    const name = document.getElementById('pse-ex-name').value.trim();
    if (!name) { document.getElementById('pse-ex-name').focus(); return; }
    const fields = {
      name,
      target_sets: Number(document.getElementById('pse-ex-sets').value) || 4,
      target_reps: document.getElementById('pse-ex-reps').value.trim() || '10',
      rest_sec: Number(document.getElementById('pse-ex-rest').value) || 90,
      technique: document.getElementById('pse-ex-tech').value.trim() || null,
    };
    const btn = document.getElementById('pse-add-ex-btn');
    btn.disabled = true; btn.textContent = 'Adding...';
    try {
      const { addExercise, loadProgramFull } = await getProgMod();
      await addExercise(sessId, fields);
      document.getElementById('pse-ex-name').value = '';
      document.getElementById('pse-ex-tech').value = '';
      const progId = ov.dataset.progId;
      const { sessions } = await loadProgramFull(progId);
      const sess = sessions.find(s => s.id === sessId);
      renderSessExList(sessId, sess ? (sess.exercises||[]) : []);
    } catch(e) { alert('Ajout impossible : ' + e.message); }
    btn.disabled = false; btn.textContent = 'Ajouter un exercice';
  }

  // Hook into strength-tab switch to lazy-init programs panel
  const _origSwitchStrengthTab = switchStrengthTab;
  switchStrengthTab = function(name) {
    _origSwitchStrengthTab(name);
    if (name === 'programs') initPrograms();
  };

  // ── Workout Player ────────────────────────────────────────────

  const _wp = {
    logId: null, programId: null, sessionId: null, sessionName: null,
    groups: [], groupIdx: 0, ssPos: 0,
    loggedSets: {}, prevPerf: {}, exerciseTargets: {},
    startMs: 0, elapsedIv: null,
    restSecs: 0, restTotal: 0, restIv: null,
    aaIv: null, aaCount: 0,
    feeling: null,
  };

  function _wpBuildGroups(exercises) {
    const groups = [], used = new Set();
    for (const ex of exercises) {
      if (used.has(ex.id)) continue;
      if (ex.is_superset && ex.superset_with_id) {
        const partner = exercises.find(e => e.id === ex.superset_with_id);
        if (partner && !used.has(partner.id)) {
          groups.push([ex, partner]); used.add(ex.id); used.add(partner.id); continue;
        }
      }
      groups.push([ex]); used.add(ex.id);
    }
    return groups;
  }

  async function openWorkoutPlayer(programId, sessionId, sessionName, exercises) {
    if (_wp.logId) {
      if (!confirm('Une séance est déjà en cours. La quitter ?')) return;
      _wpStop(true);
    }
    let logId;
    try {
      const { startWorkout } = await import('../workouts-data.js');
      const log = await startWorkout(programId, sessionId, sessionName);
      logId = log.id;
    } catch(e) { alert('Impossible de démarrer la séance : ' + e.message); return; }

    _wp.logId = logId;
    _wp.programId = programId; _wp.sessionId = sessionId; _wp.sessionName = sessionName;
    _wp.groups = _wpBuildGroups(exercises);
    _wp.groupIdx = 0; _wp.ssPos = 0;
    _wp.loggedSets = {}; _wp.prevPerf = {}; _wp.exerciseTargets = {};
    exercises.forEach(ex => { _wp.loggedSets[ex.id] = []; _wp.exerciseTargets[ex.id] = ex.target_sets || 4; });
    _wp.startMs = Date.now(); _wp.feeling = null;

    document.getElementById('wpOverlay').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    document.getElementById('wpSessionLabel').textContent = sessionName || 'WORKOUT';
    _wpWireStaticButtons();
    _wpStartElapsed();
    _wpStopRest();
    _wpRender();
    if (_wp.groups[0]) _wpLoadPrevPerf(_wp.groups[0][0]);
  }

  function _wpStop(silent) {
    clearInterval(_wp.elapsedIv); clearInterval(_wp.restIv); clearInterval(_wp.aaIv);
    _wp.logId = null; _wp.elapsedIv = null; _wp.restIv = null; _wp.aaIv = null;
    document.getElementById('wpOverlay').classList.add('hidden');
    document.getElementById('wpFinishModal').classList.add('hidden');
    document.body.style.overflow = '';
  }

  function _wpWireStaticButtons() {
    document.getElementById('wpQuitBtn').onclick = () => {
      if (confirm('Quitter la séance ? Ce qui n’est pas enregistré sera perdu.')) _wpStop(true);
    };
    document.getElementById('wpFinishBtn').onclick = _wpOpenFinish;
    document.getElementById('wpPrevEx').onclick = () => _wpMove(-1);
    document.getElementById('wpNextEx').onclick = () => _wpMove(1);
    document.getElementById('wpRestSkip').onclick = _wpStopRest;
    document.getElementById('wpRestMinus').onclick = () => { _wp.restSecs = Math.max(0, _wp.restSecs - 30); _wpUpdateRestDisplay(); };
    document.getElementById('wpRestPlus').onclick = () => { _wp.restSecs += 30; _wp.restTotal = Math.max(_wp.restTotal, _wp.restSecs); _wpUpdateRestDisplay(); };
    document.getElementById('wpSaveBtn').onclick = _wpSaveWorkout;
    document.getElementById('wpDiscardBtn').onclick = () => { if (confirm('Discard workout?')) _wpStop(true); };
    document.querySelectorAll('#wpFinishModal .wp-feel-btn').forEach(btn => {
      btn.onclick = () => {
        _wp.feeling = btn.dataset.feeling;
        document.querySelectorAll('#wpFinishModal .wp-feel-btn').forEach(b => b.classList.toggle('selected', b === btn));
      };
    });
  }

  function _wpStartElapsed() {
    clearInterval(_wp.elapsedIv);
    _wp.elapsedIv = setInterval(() => {
      const s = Math.floor((Date.now() - _wp.startMs) / 1000);
      document.getElementById('wpElapsed').textContent = Math.floor(s/60) + ':' + String(s%60).padStart(2,'0');
    }, 1000);
  }

  async function _wpLoadPrevPerf(ex) {
    if (!ex || ex.name in _wp.prevPerf) return;
    _wp.prevPerf[ex.name] = null;
    try {
      const { getPreviousPerformance } = await import('../workouts-data.js');
      _wp.prevPerf[ex.name] = await getPreviousPerformance(ex.name);
      const cur = _wp.groups[_wp.groupIdx]?.[_wp.ssPos];
      if (cur && cur.id === ex.id) _wpRender();
    } catch(e) {}
  }

  function _wpRender() {
    const total = _wp.groups.length;
    const group = _wp.groups[_wp.groupIdx];
    if (!group) return;
    const ex = group[_wp.ssPos];
    const isSuperset = group.length === 2;
    const partner = isSuperset ? group[1 - _wp.ssPos] : null;

    document.getElementById('wpExerciseIdx').textContent =
      'Exercise ' + (_wp.groupIdx + 1) + '/' + total + (isSuperset ? ' · SUPERSET' : '');
    document.getElementById('wpPrevEx').disabled = _wp.groupIdx === 0 && _wp.ssPos === 0;
    document.getElementById('wpNextEx').disabled = _wp.groupIdx === _wp.groups.length - 1;

    const prevData = _wp.prevPerf[ex.name];
    const prevSets = prevData?.sets || [];
    const logged = _wp.loggedSets[ex.id] || [];
    const target = _wp.exerciseTargets[ex.id] || 4;
    const totalRows = Math.max(target, logged.length + 1);
    const isLb = state.units === 'lb';
    const toDisp = w => isLb ? +(w * 2.20462).toFixed(1) : w;
    const unitLbl = isLb ? 'LBS' : 'KG';

    let rows = '';
    for (let i = 0; i < totalRows; i++) {
      const done = i < logged.length;
      const ls = done ? logged[i] : null;
      const prevW = prevSets[i] ? toDisp(prevSets[i].weight_kg) : null;
      const prev = prevW !== null ? prevW + unitLbl.toLowerCase() + '×' + prevSets[i].reps : '—';
      const ph_kg = !done && prevSets[i] ? toDisp(prevSets[i].weight_kg) : '';
      const ph_r  = !done && prevSets[i] ? prevSets[i].reps : '';
      const dispVal = done ? toDisp(ls.weight_kg) : '';
      rows += `<div class="wp-set-row${done?' logged':''}" data-idx="${i}">
        <div class="wp-set-num">${i+1}</div>
        <div class="wp-set-prev">${prev}</div>
        <input class="wp-set-input" type="number" inputmode="decimal" step="${isLb?'1':'0.5'}" min="0" placeholder="${ph_kg}" value="${dispVal}" ${done?'disabled':''} autocomplete="off">
        <input class="wp-set-input" type="number" inputmode="numeric" step="1" min="0" placeholder="${ph_r}" value="${done?ls.reps:''}" ${done?'disabled':''} autocomplete="off">
        <button class="wp-check-btn${done?' done':''}" data-idx="${i}">${done?'✓':'○'}</button>
      </div>`;
    }

    const currentCardHtml = `
      ${isSuperset ? `<div class="wp-superset-tag">Superset with ${escHtml(partner.name)}</div>` : ''}
      <div id="wpAutoAdvance" class="wp-auto-advance hidden"><span class="wp-aa-text">Prochain dans <b id="wpAaCount">5</b>s</span><button class="wp-aa-stay" id="wpAaStay">Stay</button></div>
      <div class="wp-ex-name">${escHtml(ex.name)}</div>
      ${ex.technique ? `<div class="wp-ex-technique">${escHtml(ex.technique)}</div>` : ''}
      <div class="wp-ex-target-line">${target} sets × ${ex.target_reps} · ${ex.rest_sec}s rest</div>
      <div class="wp-sets-head"><span>#</span><span>Avant</span><span>${unitLbl}</span><span>Rép.</span><span></span></div>
      ${rows}
      <button class="wp-add-set-btn" id="wpAddSet">+ Ajouter une série</button>
      ${isSuperset ? `<button class="wp-ss-switch" id="wpSsSwitch">Switch to ${escHtml(partner.name)} →</button>` : ''}
    `;

    // Build full exercise list: current expanded, others collapsed
    let listHtml = '';
    for (let gi = 0; gi < total; gi++) {
      const g = _wp.groups[gi];
      const isCur = gi === _wp.groupIdx;
      const gEx = g[isCur ? _wp.ssPos : 0];
      const gLogged = (_wp.loggedSets[gEx.id]||[]).length;
      const gTarget = _wp.exerciseTargets[gEx.id] || 4;
      const gDone = gLogged >= gTarget;
      const gSS = g.length === 2;
      if (isCur) {
        listHtml += `<div class="wp-ex-item wp-ex-current" id="wpExCard">${currentCardHtml}</div>`;
      } else {
        listHtml += `<div class="wp-ex-item wp-ex-collapsed${gDone?' wp-ex-done':''}" data-gi="${gi}">
          ${gSS ? '<span class="wp-ss-badge">SS</span>' : ''}
          <div class="wp-ex-collapsed-name">${escHtml(gEx.name)}</div>
          <div class="wp-ex-collapsed-meta">${gDone ? '✓' : gLogged+'/'+gTarget}</div>
        </div>`;
      }
    }
    document.getElementById('wpBody').innerHTML = listHtml;

    // Wire current exercise buttons
    document.getElementById('wpAddSet').onclick = () => { _wp.exerciseTargets[ex.id]++; _wpRender(); };
    document.getElementById('wpSsSwitch')?.addEventListener('click', () => {
      _wp.ssPos = 1 - _wp.ssPos; _wpRender(); _wpLoadPrevPerf(_wp.groups[_wp.groupIdx][_wp.ssPos]);
    });
    document.getElementById('wpAaStay')?.addEventListener('click', () => {
      clearInterval(_wp.aaIv); document.getElementById('wpAutoAdvance').classList.add('hidden');
    });
    document.getElementById('wpExCard').querySelectorAll('.wp-check-btn').forEach(btn => {
      btn.addEventListener('click', () => _wpLogSet(ex, parseInt(btn.dataset.idx)));
    });
    // Select all on focus for easier input
    document.getElementById('wpExCard').querySelectorAll('.wp-set-input').forEach(inp => {
      inp.addEventListener('focus', () => inp.select());
    });
    // Wire collapsed exercise items — tap to jump
    document.querySelectorAll('.wp-ex-collapsed').forEach(el => {
      el.addEventListener('click', () => {
        _wp.groupIdx = parseInt(el.dataset.gi);
        _wp.ssPos = 0;
        _wpRender();
        _wpLoadPrevPerf(_wp.groups[_wp.groupIdx][0]);
        document.getElementById('wpBody').scrollTop = 0;
      });
    });

    if (isSuperset) _wpLoadPrevPerf(partner);
  }

  async function _wpLogSet(ex, idx) {
    const card = document.getElementById('wpExCard');
    const row = card.querySelector(`[data-idx="${idx}"]`);
    if (!row || idx < (_wp.loggedSets[ex.id]||[]).length) return;
    const kgIn = row.querySelector('[inputmode="decimal"]');
    const rIn  = row.querySelector('[inputmode="numeric"]');
    const dispW = parseFloat(kgIn.value || kgIn.placeholder) || 0;
    const kg    = state.units === 'lb' ? +(dispW / 2.20462).toFixed(3) : dispW;
    const reps = parseInt(rIn.value || rIn.placeholder) || 0;
    if (!reps) { rIn.focus(); return; }

    _wp.loggedSets[ex.id] = [...(_wp.loggedSets[ex.id]||[]), { set_num: idx+1, weight_kg: kg, reps }];

    try {
      const { logExerciseSet } = await import('../workouts-data.js');
      logExerciseSet(_wp.logId, ex.id, ex.name, idx+1, kg, reps, null, null);
    } catch(e) { console.error('logExerciseSet', e); }

    const group = _wp.groups[_wp.groupIdx];
    const isSuperset = group.length === 2;
    const doneCount = _wp.loggedSets[ex.id].length;
    const target = _wp.exerciseTargets[ex.id] || 4;

    if (isSuperset && _wp.ssPos === 0) {
      _wp.ssPos = 1; _wpRender(); _wpLoadPrevPerf(group[1]);
    } else {
      if (isSuperset) _wp.ssPos = 0;
      _wpStartRest(ex.rest_sec || 90);
      _wpRender();
      if (doneCount >= target) _wpAutoAdvanceTrigger();
    }
  }

  function _wpStartRest(secs) {
    _wp.restSecs = secs; _wp.restTotal = secs;
    clearInterval(_wp.restIv);
    document.getElementById('wpRestBar').classList.remove('hidden');
    _wpUpdateRestDisplay();
    _wp.restIv = setInterval(() => {
      _wp.restSecs--;
      if (_wp.restSecs <= 0) { _wp.restSecs = 0; _wpUpdateRestDisplay(); _wpStopRest(); if (navigator.vibrate) navigator.vibrate([100,50,100]); }
      else _wpUpdateRestDisplay();
    }, 1000);
  }

  function _wpStopRest() {
    clearInterval(_wp.restIv); _wp.restIv = null;
    document.getElementById('wpRestBar')?.classList.add('hidden');
  }

  function _wpUpdateRestDisplay() {
    const s = _wp.restSecs;
    const el = document.getElementById('wpRestTime');
    if (el) el.textContent = Math.floor(s/60) + ':' + String(s%60).padStart(2,'0');
    const bar = document.getElementById('wpRestBar');
    const frac = _wp.restTotal > 0 ? s / _wp.restTotal : 0;
    if (bar && el) {
      if (frac > 0.5)      { bar.style.background='rgba(61,208,255,0.08)'; el.style.color='var(--good)'; }
      else if (frac > 0.2) { bar.style.background='rgba(255,138,110,0.08)'; el.style.color='var(--warn)'; }
      else                 { bar.style.background='rgba(255,138,110,0.08)'; el.style.color='var(--bad)'; }
    }
  }

  function _wpAutoAdvanceTrigger() {
    _wp.aaCount = 5;
    const aa = document.getElementById('wpAutoAdvance');
    if (!aa) return;
    aa.classList.remove('hidden');
    const cnt = document.getElementById('wpAaCount');
    if (cnt) cnt.textContent = _wp.aaCount;
    clearInterval(_wp.aaIv);
    _wp.aaIv = setInterval(() => {
      _wp.aaCount--;
      const c = document.getElementById('wpAaCount');
      if (c) c.textContent = _wp.aaCount;
      if (_wp.aaCount <= 0) { clearInterval(_wp.aaIv); document.getElementById('wpAutoAdvance')?.classList.add('hidden'); _wpMove(1); }
    }, 1000);
  }

  function _wpMove(dir) {
    clearInterval(_wp.aaIv); document.getElementById('wpAutoAdvance')?.classList.add('hidden');
    const newIdx = _wp.groupIdx + dir;
    if (newIdx < 0 || newIdx >= _wp.groups.length) return;
    _wp.groupIdx = newIdx; _wp.ssPos = 0;
    _wpStopRest(); _wpRender();
    const ex = _wp.groups[_wp.groupIdx][0];
    _wpLoadPrevPerf(ex);
    document.getElementById('wpBody').scrollTop = 0;
  }

  function _wpOpenFinish() {
    const durMin = Math.round((Date.now() - _wp.startMs) / 60000);
    let vol = 0, sets = 0, exDone = 0;
    Object.values(_wp.loggedSets).forEach(arr => { if (arr.length) exDone++; arr.forEach(s => { sets++; vol += (s.weight_kg||0)*(s.reps||0); }); });
    document.getElementById('wpFinishStats').innerHTML = `
      <div class="wp-stat-box"><div class="wp-stat-val">${durMin}</div><div class="wp-stat-lbl">Minutes</div></div>
      <div class="wp-stat-box"><div class="wp-stat-val">${sets}</div><div class="wp-stat-lbl">séries</div></div>
      <div class="wp-stat-box"><div class="wp-stat-val">${vol>0?Math.round(vol)+'':'—'}</div><div class="wp-stat-lbl">VOL kg</div></div>`;
    document.getElementById('wpFinishNotes').value = '';
    document.querySelectorAll('#wpFinishModal .wp-feel-btn').forEach(b => b.classList.remove('selected'));
    _wp.feeling = null;
    document.getElementById('wpFinishModal').classList.remove('hidden');
  }

  async function _wpSaveWorkout() {
    const btn = document.getElementById('wpSaveBtn');
    btn.disabled = true; btn.textContent = 'SAVING...';
    try {
      const { finishWorkout } = await import('../workouts-data.js');
      const durMin = Math.round((Date.now() - _wp.startMs) / 60000);
      let vol = 0;
      Object.values(_wp.loggedSets).forEach(arr => arr.forEach(s => { vol += (s.weight_kg||0)*(s.reps||0); }));
      await finishWorkout(_wp.logId, {
        durationMin: durMin,
        totalVolumeKg: vol > 0 ? Math.round(vol) : null,
        feeling: _wp.feeling,
        notes: document.getElementById('wpFinishNotes').value.trim() || null,
      });
      _wpStop(false);
    } catch(e) { btn.disabled = false; btn.textContent = 'Enregistrer la séance'; alert('Enregistrement impossible : ' + e.message); }
  }

  // ── HISTORY (Step 6) ─────────────────────────────────────────

  let _histInited = false;
  let _histOffset = 0;
  const _histLimit = 20;
  const _feelEmoji = { great:'🤩', good:'😊', ok:'😐', bad:'😞', terrible:'🤢' };

  async function initHistory() {
    if (_histInited) return;
    _histInited = true;
    document.getElementById('histDetailBack').addEventListener('click', () => {
      document.getElementById('histViewDetail').hidden = true;
      document.getElementById('histViewList').hidden = false;
    });
    document.getElementById('histLoadMore').addEventListener('click', loadMoreHistory);
    await loadHistoryList(true);
  }

  async function loadHistoryList(reset) {
    if (reset) { _histOffset = 0; document.getElementById('histList').innerHTML = '<div class="prog-loading">Chargement…</div>'; }
    try {
      const { loadWorkoutHistory } = await import('../workouts-data.js');
      const rows = await loadWorkoutHistory(_histLimit, _histOffset);
      const list = document.getElementById('histList');
      if (reset) list.innerHTML = '';
      if (!rows.length && _histOffset === 0) { list.innerHTML = '<div class="prog-empty">Aucune séance notée. Termine une séance pour la voir ici.</div>'; document.getElementById('histLoadMore').classList.add('hidden'); return; }
      rows.forEach(w => {
        const card = document.createElement('div');
        card.className = 'hist-card';
        const feel = _feelEmoji[w.feeling] || '💪';
        const dur  = w.duration_min ? w.duration_min + ' min' : '';
        const vol  = w.total_volume_kg ? Math.round(w.total_volume_kg) + ' kg vol' : '';
        const meta = [dur, vol].filter(Boolean).join(' · ');
        card.innerHTML = `
          <div class="hist-card-feeling">${feel}</div>
          <div class="hist-card-main">
            <div class="hist-card-date">${_histFmtDate(w.date)}</div>
            <div class="hist-card-session">${escHtml(w.session_name || 'Freestyle workout')}</div>
            ${meta ? `<div class="hist-card-meta"><span>${meta}</span></div>` : ''}
          </div>
          <div class="hist-card-arrow">›</div>`;
        card.addEventListener('click', () => showHistoryDetail(w.id));
        list.appendChild(card);
      });
      _histOffset += rows.length;
      document.getElementById('histLoadMore').classList.toggle('hidden', rows.length < _histLimit);
    } catch(e) { document.getElementById('histList').innerHTML = '<div class="prog-empty">Chargement impossible.</div>'; console.error(e); }
  }

  async function loadMoreHistory() { await loadHistoryList(false); }

  async function showHistoryDetail(workoutLogId) {
    document.getElementById('histViewList').hidden = true;
    document.getElementById('histViewDetail').hidden = false;
    const content = document.getElementById('histDetailContent');
    content.innerHTML = '<div class="prog-loading">Chargement…</div>';
    try {
      const { loadWorkoutDetail } = await import('../workouts-data.js');
      const { workout: w, exercises } = await loadWorkoutDetail(workoutLogId);
      const feel = _feelEmoji[w.feeling] || '';
      const dur  = w.duration_min ? w.duration_min + ' min' : '—';
      const vol  = w.total_volume_kg ? Math.round(w.total_volume_kg) + ' kg' : '—';
      const exBlocks = exercises.map(ex => {
        const sets = (ex.sets || []);
        if (!sets.length) return '';
        const rows = sets.map((s, i) => {
          const kg = s.weight_kg ?? s.weight ?? 0;
          return `<div class="hist-set-row"><div class="hist-set-num">${i+1}</div><div>${kg ? kg + ' kg' : '—'}</div><div>${s.reps || '—'} reps</div></div>`;
        }).join('');
        return `<div class="hist-ex-block">
          <div class="hist-ex-name">${escHtml(ex.name || '?')}</div>
          <div class="hist-sets-head"><span>#</span><span>Poids</span><span>Rép.</span></div>
          ${rows}
        </div>`;
      }).join('');
      content.innerHTML = `
        <div class="hist-det-head">
          <div class="hist-det-date">${feel} ${_histFmtDate(w.date)}</div>
          <div class="hist-det-session">${escHtml(w.session_name || 'Freestyle workout')}</div>
          <div class="hist-det-stats"><span>${dur}</span><span>${vol}</span><span>${exercises.length} exercises</span></div>
          ${w.notes ? `<div style="margin-top:8px;font-size:12px;color:var(--text-2);font-style:italic">${escHtml(w.notes)}</div>` : ''}
        </div>
        ${exBlocks || '<div class="prog-empty">Aucune donnée d’exercice.</div>'}`;
    } catch(e) { content.innerHTML = '<div class="prog-empty">Le détail n’a pas pu être chargé.</div>'; console.error(e); }
  }

  function _histFmtDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T12:00:00');
    return d.toLocaleDateString('fr-CA', { weekday:'short', day:'numeric', month:'short', year:'numeric' });
  }

  // ── PR TRACKER (Step 7) ──────────────────────────────────────

  let _prInited = false;
  let _prSort = '1rm';

  async function initPRTracker() {
    if (_prInited) return;
    _prInited = true;
    document.querySelectorAll('.pr-sort-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.pr-sort-btn').forEach(b => b.classList.toggle('active', b === btn));
        _prSort = btn.dataset.sort;
        _renderPRList(_prSort);
      });
    });
    await _loadPRData();
  }

  let _prData = null;

  async function _loadPRData() {
    document.getElementById('prList').innerHTML = '<div class="prog-loading">Chargement des records…</div>';
    try {
      const allLogs = await GymData.loadAllLogs();
      const exercises = await GymData.loadExercises();
      const nameMap = {};
      exercises.forEach(ex => { nameMap[ex.id] = ex.name; });
      _prData = [];
      for (const [exId, entries] of Object.entries(allLogs)) {
        const name = nameMap[exId] || exId;
        // entries: [{date, sets}] sorted newest first
        const sessionBest = entries.map(e => {
          const sets = (e.sets || []);
          let best = 0;
          sets.forEach(s => {
            const kg = s.weight_kg ?? s.weight ?? 0;
            const reps = s.reps || 1;
            if (kg > 0) best = Math.max(best, kg * (1 + reps / 30));
            else if (reps > 0) best = Math.max(best, reps); // bodyweight: use reps as proxy
          });
          return { date: e.date, best1rm: best };
        }).filter(x => x.best1rm > 0);
        if (!sessionBest.length) continue;
        const best1rm = Math.max(...sessionBest.map(x => x.best1rm));
        const lastDate = sessionBest[0].date; // entries sorted newest first
        const sparkData = sessionBest.slice(0, 10).reverse(); // oldest→newest for spark
        _prData.push({ exId, name, best1rm, lastDate, sparkData });
      }
      _renderPRList(_prSort);
    } catch(e) { document.getElementById('prList').innerHTML = '<div class="prog-empty">Chargement impossible.</div>'; console.error(e); }
  }

  function _renderPRList(sort) {
    if (!_prData) return;
    const sorted = [..._prData].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'recent') return b.lastDate.localeCompare(a.lastDate);
      return b.best1rm - a.best1rm; // '1rm'
    });
    if (!sorted.length) { document.getElementById('prList').innerHTML = '<div class="prog-empty">Aucun exercice noté.</div>'; return; }
    const prIsLb = state.units === 'lb';
    const prConv = v => prIsLb ? v * 2.20462 : v;
    const prUnit = prIsLb ? ' lbs' : ' kg';
    document.getElementById('prList').innerHTML = sorted.map(pr => {
      const v = prConv(pr.best1rm);
      const label = v >= 1 ? Math.round(v) + prUnit : v.toFixed(1) + prUnit;
      const spark = _prSparkline(pr.sparkData);
      const ago = _prDateAgo(pr.lastDate);
      return `<div class="pr-row">
        <div class="pr-name">${escHtml(pr.name)}</div>
        ${spark}
        <div class="pr-1rm">${label}</div>
        <div class="pr-meta">${ago}</div>
      </div>`;
    }).join('');
  }

  function _prSparkline(data) {
    if (data.length < 2) return '<svg class="pr-spark" width="50" height="18"></svg>';
    const vals = data.map(d => d.best1rm);
    const mn = Math.min(...vals), mx = Math.max(...vals);
    const W = 50, H = 16, pad = 2;
    const pts = vals.map((v, i) => {
      const x = pad + (i / (vals.length - 1)) * (W - pad * 2);
      const y = H - pad - ((v - mn) / (mx - mn + 0.001)) * (H - pad * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    return `<svg class="pr-spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><polyline class="pr-spark-line" points="${pts}"/></svg>`;
  }

  function _prDateAgo(dateStr) {
    if (!dateStr) return '';
    const diff = Math.floor((Date.now() - new Date(dateStr + 'T12:00:00').getTime()) / 86400000);
    if (diff === 0) return 'aujourd’hui';
    if (diff === 1) return '1d ago';
    if (diff < 30) return diff + 'd ago';
    if (diff < 365) return Math.floor(diff/30) + 'mo ago';
    return Math.floor(diff/365) + 'yr ago';
  }

  // Extend switchStrengthTab to lazy-init history + PR tracker
  const _origSST2 = switchStrengthTab;
  switchStrengthTab = function(name) {
    _origSST2(name);
    if (name === 'history') initHistory();
    if (name === 'stats') initPRTracker();
  };


  // ── STRETCHING TAB ──────────────────────────────────────────────

  let _stchMod = null;
  let _stchInit = false;
  let _stchRoutines = [];
  let _stchLogs = [];
  let _stchDetailRoutineId = null;
  let _stchDetailStretches = [];
  let _stchEditRoutineId = null;
  let _stchEditStretchId = null;

  async function getStchMod() {
    if (!_stchMod) _stchMod = await import('../stretching-data.js');
    return _stchMod;
  }

  function stchToday() { return TZ.todayStr(); }
  function stch30DaysAgo() {
    return TZ.addDays(TZ.todayStr(), -29);
  }

  async function initStretchingTab() {
    if (_stchInit) { await refreshStchData(); return; }
    _stchInit = true;
    initStchEventListeners();
    await refreshStchData();
  }

  async function refreshStchData() {
    const mod = await getStchMod();
    try {
      [_stchRoutines, _stchLogs] = await Promise.all([
        mod.loadRoutines(),
        mod.loadStretchingLogs(stch30DaysAgo(), stchToday())
      ]);
    } catch (e) { console.error('Stretching load error:', e); return; }
    stchPopulateSelect();
    stchRenderStreak();
    stchRenderRoutines();
    const histPanel = document.getElementById('stchHistoryPanel');
    if (!histPanel.hidden) stchRenderCalendar();
  }

  function stchPopulateSelect() {
    const sel = document.getElementById('stchRoutinePick');
    const prev = sel.value;
    sel.innerHTML = '<option value="">Choisir une routine</option>' +
      _stchRoutines.map(r => `<option value="${escHtml(r.id)}">${escHtml(r.name)}</option>`).join('');
    if (prev) sel.value = prev;
  }

  function stchRenderStreak() {
    const streak = _stchMod.computeCurrentStreak(_stchLogs);
    const badge = document.getElementById('stchStreakBadge');
    badge.textContent = streak > 0 ? `${streak} jour${streak > 1 ? 's' : ''} de suite` : 'Aucune série en cours';
    badge.style.color = streak > 0 ? 'var(--good)' : 'var(--text-3)';
  }

  function stchRenderRoutines() {
    const el = document.getElementById('stchRoutinesList');
    if (!_stchRoutines.length) {
      el.innerHTML = '<div class="stch-empty">Aucune routine pour l’instant.</div>';
      return;
    }
    const lastUsed = {};
    _stchLogs.forEach(l => {
      if (l.routine_id && (!lastUsed[l.routine_id] || l.date > lastUsed[l.routine_id]))
        lastUsed[l.routine_id] = l.date;
    });
    el.innerHTML = _stchRoutines.map(r => `
      <div class="stch-routine-card">
        <div class="stch-rc-info">
          <div class="stch-rc-name">${escHtml(r.name)}</div>
          ${r.description ? `<div class="stch-rc-desc">${escHtml(r.description)}</div>` : ''}
          ${lastUsed[r.id] ? `<div class="stch-rc-last">Last: ${lastUsed[r.id]}</div>` : ''}
        </div>
        <div class="stch-rc-actions">
          <button class="stch-rc-btn" data-action="start" data-rid="${escHtml(r.id)}" title="Commencer">▶</button>
          <button class="stch-rc-btn" data-action="edit" data-rid="${escHtml(r.id)}" title="Modifier les étirements">✎</button>
          <button class="stch-rc-btn danger" data-action="delete" data-rid="${escHtml(r.id)}" title="Supprimer">✕</button>
        </div>
      </div>
    `).join('');
  }

  function stchRenderCalendar() {
    const todayT = TZ.todayStr();
    const days = [];
    for (let i = 29; i >= 0; i--) days.push(TZ.addDays(todayT, -i));
    const loggedDates = new Set(_stchLogs.map(l => l.date));
    document.getElementById('stchHistoryCal').innerHTML = `<div class="stch-cal">${
      days.map(date => `<div class="stch-cal-cell${loggedDates.has(date) ? ' logged' : ''}" data-date="${date}" title="${date}">${date.slice(8)}</div>`).join('')
    }</div>`;

    const ws = TZ.addDays(todayT, -6);
    const weekLogs  = _stchLogs.filter(l => l.date >= ws);
    const monthLogs = _stchLogs;
    document.getElementById('stchHistTotals').innerHTML = `
      <div class="stch-hist-stat"><div class="stch-hist-stat-val">${weekLogs.length}</div><div class="stch-hist-stat-lbl">Séances cette semaine</div></div>
      <div class="stch-hist-stat"><div class="stch-hist-stat-val">${weekLogs.reduce((s,l)=>s+(l.duration_min||0),0)||'—'}</div><div class="stch-hist-stat-lbl">Min cette semaine</div></div>
      <div class="stch-hist-stat"><div class="stch-hist-stat-val">${monthLogs.length}</div><div class="stch-hist-stat-lbl">Sessions (30d)</div></div>
      <div class="stch-hist-stat"><div class="stch-hist-stat-val">${monthLogs.reduce((s,l)=>s+(l.duration_min||0),0)||'—'}</div><div class="stch-hist-stat-lbl">Min (30 j)</div></div>
    `;
    document.getElementById('stchHistDayDetail').innerHTML = '';
  }

  function initStchEventListeners() {
    document.getElementById('stchLogBtn').addEventListener('click', handleStchLog);
    document.getElementById('stchNewRoutineBtn').addEventListener('click', () => openStchRoutineModal(null));

    document.getElementById('stchHistoryToggle').addEventListener('click', function () {
      const panel = document.getElementById('stchHistoryPanel');
      const show = panel.hidden;
      panel.hidden = !show;
      this.textContent = show ? 'Masquer ▴' : 'Voir ▾';
      this.setAttribute('aria-expanded', String(show));
      if (show) stchRenderCalendar();
    });

    document.getElementById('stchRoutinesList').addEventListener('click', async e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, rid } = btn.dataset;
      if (action === 'start')  { openStchSession(rid); return; }
      if (action === 'edit')   { openStchDetailModal(rid); return; }
      if (action === 'delete') {
        if (!confirm('Supprimer cette routine et tous ses étirements ?')) return;
        try { const mod = await getStchMod(); await mod.deleteRoutine(rid); await refreshStchData(); }
        catch (e) { alert('Erreur : ' + e.message); }
      }
    });

    // Calendar day click → show logs for that day
    document.getElementById('stchHistoryCal').addEventListener('click', e => {
      const cell = e.target.closest('.stch-cal-cell');
      if (!cell) return;
      const date = cell.dataset.date;
      const dayLogs = _stchLogs.filter(l => l.date === date);
      const el = document.getElementById('stchHistDayDetail');
      if (!dayLogs.length) { el.innerHTML = ''; return; }
      el.innerHTML = `<div class="stch-day-detail">
        <div class="stch-day-date">${date}</div>
        ${dayLogs.map(l => `
          <div class="stch-day-log-row">
            <span>${escHtml(l.stretch_routines?.name || 'No routine selected')}</span>
            ${l.duration_min ? `<span class="stch-day-dur">${l.duration_min} min</span>` : ''}
            ${l.notes ? `<div class="stch-day-notes">${escHtml(l.notes)}</div>` : ''}
          </div>`).join('')}
      </div>`;
    });

    // Routine modal
    document.getElementById('stchRoutineModalClose').addEventListener('click', closeStchRoutineModal);
    document.getElementById('stchRoutineModalSave').addEventListener('click', handleStchRoutineSave);
    document.getElementById('stchRoutineModal').addEventListener('click', e => { if (e.target === document.getElementById('stchRoutineModal')) closeStchRoutineModal(); });

    // Detail modal
    document.getElementById('stchDetailModalClose').addEventListener('click', closeStchDetailModal);
    document.getElementById('stchDetailModal').addEventListener('click', e => { if (e.target === document.getElementById('stchDetailModal')) closeStchDetailModal(); });
    document.getElementById('stchDetailAddStretchBtn').addEventListener('click', () => openStchStretchModal(null));
    document.getElementById('stchDetailStretchList').addEventListener('click', async e => {
      const btn = e.target.closest('[data-saction]');
      if (!btn) return;
      const { saction, sid } = btn.dataset;
      if (saction === 'edit') {
        const s = _stchDetailStretches.find(x => x.id === sid);
        if (s) openStchStretchModal(s);
      } else if (saction === 'delete') {
        if (!confirm('Supprimer cet étirement ?')) return;
        try { const mod = await getStchMod(); await mod.deleteStretch(sid); await openStchDetailModal(_stchDetailRoutineId); }
        catch (e) { alert('Erreur : ' + e.message); }
      } else if (saction === 'up' || saction === 'down') {
        await stchMoveStretch(sid, saction === 'up' ? -1 : 1);
      }
    });

    // Stretch modal
    document.getElementById('stchStretchModalClose').addEventListener('click', closeStchStretchModal);
    document.getElementById('stchStretchModal').addEventListener('click', e => { if (e.target === document.getElementById('stchStretchModal')) closeStchStretchModal(); });
    document.getElementById('stchStretchModalSave').addEventListener('click', handleStchStretchSave);
    document.getElementById('stchStretchPhotoInput').addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      document.getElementById('stchStretchPhotoPreview').innerHTML =
        `<img src="${escHtml(url)}" class="stch-photo-preview-img" alt="Preview">`;
    });
    document.getElementById('stchStretchPhotoRemove').addEventListener('click', handleStchPhotoRemove);
    const sd = document.getElementById('stchDate'); sd.value = sd.max = stchToday();
  }

  async function handleStchLog() {
    const routineId  = document.getElementById('stchRoutinePick').value || null;
    const durationMin = parseInt(document.getElementById('stchDurationInput').value) || null;
    const notes       = document.getElementById('stchNotesInput').value.trim();
    const date        = document.getElementById('stchDate').value || stchToday();
    if (date > stchToday()) { stchShowToast('Cette date est dans le futur.'); return; }
    try {
      const mod = await getStchMod();
      const log = await mod.addStretchingLog({ routine_id: routineId, date, duration_min: durationMin, notes });
      const routineName = routineId ? (_stchRoutines.find(r => r.id === routineId)?.name || '') : '';
      stchShowToast(
        `✓ Noté${durationMin ? ' ' + durationMin + ' min' : ''}${routineName ? ' · ' + routineName : ''}`,
        log.id
      );
      document.getElementById('stchRoutinePick').value = '';
      document.getElementById('stchDurationInput').value = '';
      document.getElementById('stchNotesInput').value = '';
      await refreshStchData();
    } catch (e) { alert('Erreur : ' + e.message); }
  }

  function stchShowToast(msg, logId) {
    const toast = document.getElementById('stchToast');
    toast.innerHTML = `<span>${escHtml(msg)}</span><button class="stch-toast-undo">Annuler</button>`;
    toast.classList.remove('hidden');
    toast.querySelector('.stch-toast-undo').onclick = async () => {
      try {
        const mod = await getStchMod();
        await mod.deleteStretchingLog(logId);
        toast.classList.add('hidden');
        await refreshStchData();
      } catch (e) { alert('Erreur : ' + e.message); }
    };
    setTimeout(() => toast.classList.add('hidden'), 5000);
  }

  // ── Routine modal ──────────────────────────────────────────────

  function openStchRoutineModal(routine) {
    _stchEditRoutineId = routine?.id || null;
    document.getElementById('stchRoutineModalTitle').textContent = routine ? 'Modifier la routine' : 'Nouvelle routine';
    document.getElementById('stchRoutineNameInput').value = routine?.name || '';
    document.getElementById('stchRoutineDescInput').value = routine?.description || '';
    document.getElementById('stchRoutineModal').removeAttribute('hidden');
  }

  function closeStchRoutineModal() {
    document.getElementById('stchRoutineModal').setAttribute('hidden', '');
    _stchEditRoutineId = null;
  }

  async function handleStchRoutineSave() {
    const name = document.getElementById('stchRoutineNameInput').value.trim();
    if (!name) { alert('Donne un nom à la routine.'); return; }
    const description = document.getElementById('stchRoutineDescInput').value.trim() || '';
    try {
      const mod = await getStchMod();
      if (_stchEditRoutineId) {
        await mod.updateRoutine(_stchEditRoutineId, { name, description });
      } else {
        await mod.addRoutine({ name, description });
      }
      closeStchRoutineModal();
      await refreshStchData();
    } catch (e) { alert('Erreur : ' + e.message); }
  }

  // ── Routine detail modal ───────────────────────────────────────

  async function openStchDetailModal(routineId) {
    _stchDetailRoutineId = routineId;
    const mod = await getStchMod();
    let routine;
    try { routine = await mod.loadRoutineWithStretches(routineId); }
    catch (e) { alert('Erreur : ' + e.message); return; }
    if (!routine) return;
    _stchDetailStretches = (routine.stretches || []).slice().sort((a, b) => a.order_index - b.order_index);
    document.getElementById('stchDetailTitle').textContent = routine.name;
    document.getElementById('stchDetailDesc').textContent  = routine.description || '';
    stchRenderDetailStretches();
    document.getElementById('stchDetailModal').removeAttribute('hidden');
  }

  function closeStchDetailModal() {
    document.getElementById('stchDetailModal').setAttribute('hidden', '');
    _stchDetailRoutineId  = null;
    _stchDetailStretches  = [];
  }

  // ── Stretching session player ──────────────────────────────────
  const _sp = { routineName:'', stretches:[], routineId:null, idx:0, startMs:0, elapsedIv:null, restIv:null, restSecs:0, restTotal:0 };

  async function openStchSession(routineId) {
    const mod = await getStchMod();
    let routine;
    try { routine = await mod.loadRoutineWithStretches(routineId); }
    catch (e) { alert('Erreur : ' + e.message); return; }
    if (!routine) return;
    const stretches = (routine.stretches || []).slice().sort((a, b) => a.order_index - b.order_index);
    if (!stretches.length) { alert('Cette routine est vide. Ajoute des étirements avec ✎.'); return; }

    _sp.routineName = routine.name;
    _sp.routineId   = routineId;
    _sp.stretches   = stretches;
    _sp.idx         = 0;
    _sp.startMs     = Date.now();

    // Load signed photo URLs
    stretches.forEach(s => {
      if (!s.photo_url) return;
      mod.getStretchPhotoUrl(s.photo_url).then(url => { s._signedUrl = url; _spRenderBody(); }).catch(() => {});
    });

    document.body.style.overflow = 'hidden';
    document.getElementById('stchSpOverlay').classList.remove('hidden');
    document.getElementById('stchSpTitle').textContent = routine.name;
    _spStartElapsed();
    _spRender();
    _spWireButtons();
  }

  function _spClose() {
    clearInterval(_sp.elapsedIv); clearInterval(_sp.restIv);
    _sp.elapsedIv = null; _sp.restIv = null;
    document.getElementById('stchSpOverlay').classList.add('hidden');
    document.body.style.overflow = '';
  }

  function _spRender() {
    _spRenderBody();
    const total = _sp.stretches.length;
    document.getElementById('stchSpProgress').textContent = (_sp.idx + 1) + ' / ' + total;
    document.getElementById('stchSpPrev').disabled = _sp.idx === 0;
    const isLast = _sp.idx === total - 1;
    document.getElementById('stchSpNext').classList.toggle('hidden', isLast);
    document.getElementById('stchSpComplete').classList.toggle('hidden', !isLast);
    _spStopRest();
  }

  function _spRenderBody() {
    const s = _sp.stretches[_sp.idx];
    if (!s) return;
    const dur = s.duration_sec || s.hold_duration_sec || 30;
    const total = _sp.stretches.length;
    const dots = _sp.stretches.map((_, i) => {
      const cls = i < _sp.idx ? 'done' : i === _sp.idx ? 'current' : '';
      return `<div class="stch-sp-dot${cls?' '+cls:''}"></div>`;
    }).join('');

    document.getElementById('stchSpBody').innerHTML = `
      <div class="stch-sp-stretch-name">${escHtml(s.name)}</div>
      <div class="stch-sp-duration-badge">${dur}s</div>
      ${s._signedUrl ? `<img class="stch-sp-photo" src="${escHtml(s._signedUrl)}" alt="${escHtml(s.name)}" loading="lazy" onerror="this.style.display='none'">` : ''}
      ${s.description ? `<div class="stch-sp-desc">${escHtml(s.description)}</div>` : ''}
      <div class="stch-sp-progress-dots">${dots}</div>
    `;
  }

  function _spStartElapsed() {
    clearInterval(_sp.elapsedIv);
    _sp.elapsedIv = setInterval(() => {
      const sec = Math.floor((Date.now() - _sp.startMs) / 1000);
      const el = document.getElementById('stchSpElapsed');
      if (el) el.textContent = Math.floor(sec/60) + ':' + String(sec%60).padStart(2,'0');
    }, 1000);
  }

  function _spStartRest(secs) {
    _sp.restSecs = Math.min(secs, 90); _sp.restTotal = _sp.restSecs;
    clearInterval(_sp.restIv);
    const body = document.getElementById('stchSpBody');
    const restHtml = `<div class="stch-sp-rest-area">
      <div class="stch-sp-rest-lbl">Repos</div>
      <div class="stch-sp-rest-time" id="spRestTime">${Math.floor(_sp.restSecs/60)}:${String(_sp.restSecs%60).padStart(2,'0')}</div>
      <button class="stch-sp-rest-skip" id="spRestSkip">Passer</button>
    </div>`;
    if (body) body.innerHTML = restHtml;
    document.getElementById('spRestSkip')?.addEventListener('click', () => {
      _spStopRest();
      _spRenderBody();
    });
    _sp.restIv = setInterval(() => {
      _sp.restSecs--;
      const t = document.getElementById('spRestTime');
      if (t) {
        t.textContent = Math.floor(_sp.restSecs/60) + ':' + String(_sp.restSecs%60).padStart(2,'0');
        const frac = _sp.restTotal > 0 ? _sp.restSecs / _sp.restTotal : 0;
        t.className = 'stch-sp-rest-time' + (frac < 0.25 ? ' danger' : frac < 0.5 ? ' warn' : '');
      }
      if (_sp.restSecs <= 0) {
        _spStopRest();
        if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
        _spRenderBody();
      }
    }, 1000);
  }

  function _spStopRest() {
    clearInterval(_sp.restIv); _sp.restIv = null;
  }

  function _spWireButtons() {
    document.getElementById('stchSpQuit').onclick = _spClose;
    document.getElementById('stchSpPrev').onclick = () => {
      if (_sp.idx > 0) { _sp.idx--; _spRender(); }
    };
    document.getElementById('stchSpNext').onclick = () => {
      if (_sp.idx < _sp.stretches.length - 1) {
        const dur = _sp.stretches[_sp.idx].duration_sec || 30;
        _sp.idx++;
        _spRender();
        _spStartRest(dur);
      }
    };
    document.getElementById('stchSpComplete').onclick = async () => {
      const elapsed = Math.round((Date.now() - _sp.startMs) / 60000);
      try {
        const mod = await getStchMod();
        await mod.addStretchingLog({
          routine_id: _sp.routineId,
          date: TZ.todayStr(),
          duration_min: Math.max(1, elapsed),
          notes: `${_sp.stretches.length} stretches completed`
        });
        await refreshStchData();
      } catch(e) { console.warn('Session log failed:', e.message); }
      window.haptic && window.haptic('success');
      _spClose();
    };
  }

  function stchRenderDetailStretches() {
    const list = document.getElementById('stchDetailStretchList');
    if (!_stchDetailStretches.length) {
      list.innerHTML = '<div class="stch-empty">Aucun étirement. Ajoute le premier ci-dessous.</div>';
      return;
    }
    list.innerHTML = _stchDetailStretches.map((s, i) => `
      <div class="stch-stretch-row" data-sid="${escHtml(s.id)}">
        <div class="stch-stretch-photo-ph" id="stch-photo-${escHtml(s.id)}">${s.photo_url ? '⏳' : '📷'}</div>
        <div class="stch-stretch-info">
          <div class="stch-stretch-name">${escHtml(s.name)}</div>
          <div class="stch-stretch-meta">${s.duration_sec}s${s.description ? ' · ' + escHtml(s.description) : ''}</div>
        </div>
        <div class="stch-stretch-acts">
          ${i > 0 ? `<button class="stch-stretch-act" data-saction="up" data-sid="${escHtml(s.id)}" title="Move up">↑</button>` : '<span style="width:26px;display:inline-block"></span>'}
          ${i < _stchDetailStretches.length - 1 ? `<button class="stch-stretch-act" data-saction="down" data-sid="${escHtml(s.id)}" title="Move down">↓</button>` : '<span style="width:26px;display:inline-block"></span>'}
          <button class="stch-stretch-act" data-saction="edit" data-sid="${escHtml(s.id)}" title="Modifier">✎</button>
          <button class="stch-stretch-act danger" data-saction="delete" data-sid="${escHtml(s.id)}" title="Supprimer">✕</button>
        </div>
      </div>
    `).join('');

    // Load signed photo URLs asynchronously
    _stchDetailStretches.forEach(s => {
      if (!s.photo_url) return;
      _stchMod.getStretchPhotoUrl(s.photo_url).then(url => {
        const ph = document.getElementById('stch-photo-' + s.id);
        if (ph) ph.innerHTML = `<img src="${escHtml(url)}" class="stch-stretch-thumb-img" alt="${escHtml(s.name)}">`;
      }).catch(() => {});
    });
  }

  async function stchMoveStretch(stretchId, dir) {
    const idx = _stchDetailStretches.findIndex(s => s.id === stretchId);
    if (idx < 0) return;
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= _stchDetailStretches.length) return;
    const copy = [..._stchDetailStretches];
    [copy[idx], copy[newIdx]] = [copy[newIdx], copy[idx]];
    try {
      const mod = await getStchMod();
      await mod.reorderStretches(_stchDetailRoutineId, copy.map(s => s.id));
      _stchDetailStretches = copy;
      stchRenderDetailStretches();
    } catch (e) { alert('Erreur : ' + e.message); }
  }

  // ── Stretch modal ──────────────────────────────────────────────

  function openStchStretchModal(stretch) {
    _stchEditStretchId = stretch?.id || null;
    document.getElementById('stchStretchModalTitle').textContent = stretch ? 'Modifier l’étirement' : 'Ajouter un étirement';
    document.getElementById('stchStretchNameInput').value = stretch?.name || '';
    document.getElementById('stchStretchDescInput').value = stretch?.description || '';
    document.getElementById('stchStretchDurInput').value  = stretch?.duration_sec || 30;
    document.getElementById('stchStretchPhotoInput').value = '';
    document.getElementById('stchStretchPhotoPreview').innerHTML = '';
    const removeBtn = document.getElementById('stchStretchPhotoRemove');
    if (stretch?.photo_url) {
      removeBtn.classList.remove('hidden');
      _stchMod.getStretchPhotoUrl(stretch.photo_url).then(url => {
        document.getElementById('stchStretchPhotoPreview').innerHTML =
          `<img src="${escHtml(url)}" class="stch-photo-preview-img" alt="Photo actuelle">`;
      }).catch(() => {});
    } else {
      removeBtn.classList.add('hidden');
    }
    document.getElementById('stchStretchModal').removeAttribute('hidden');
  }

  function closeStchStretchModal() {
    document.getElementById('stchStretchModal').setAttribute('hidden', '');
    _stchEditStretchId = null;
  }

  async function handleStchStretchSave() {
    const name        = document.getElementById('stchStretchNameInput').value.trim();
    if (!name) { alert('Donne un nom à l’étirement.'); return; }
    const description = document.getElementById('stchStretchDescInput').value.trim() || '';
    const duration_sec = parseInt(document.getElementById('stchStretchDurInput').value) || 30;
    const file        = document.getElementById('stchStretchPhotoInput').files?.[0] || null;
    try {
      const mod = await getStchMod();
      let stretchId = _stchEditStretchId;
      if (stretchId) {
        await mod.updateStretch(stretchId, { name, description, duration_sec });
      } else {
        const created = await mod.addStretch(_stchDetailRoutineId, { name, description, duration_sec });
        stretchId = created.id;
      }
      if (file) await mod.uploadStretchPhoto(stretchId, file);
      closeStchStretchModal();
      await openStchDetailModal(_stchDetailRoutineId);
    } catch (e) { alert('Erreur : ' + e.message); }
  }

  async function handleStchPhotoRemove() {
    if (!_stchEditStretchId) return;
    if (!confirm('Retirer cette photo ?')) return;
    try {
      const mod = await getStchMod();
      await mod.deleteStretchPhoto(_stchEditStretchId);
      document.getElementById('stchStretchPhotoPreview').innerHTML = '';
      document.getElementById('stchStretchPhotoRemove').classList.add('hidden');
      const s = _stchDetailStretches.find(x => x.id === _stchEditStretchId);
      if (s) s.photo_url = null;
    } catch (e) { alert('Erreur : ' + e.message); }
  }


  // ── RUNNING TAB ──────────────────────────────────────────────

  async function getRunMod() {
    if (!_runMod) _runMod = await import('../running-data.js');
    return _runMod;
  }

  async function initRunningTab() {
    if (_runInit) { await refreshRunData(); return; }
    _runInit = true;

    // Date default
    document.getElementById('runDate').value = TZ.todayStr();

    // Sub-tab switching
    document.querySelectorAll('.run-tab').forEach(btn => {
      btn.addEventListener('click', () => switchRunTab(btn.dataset.tab));
    });

    // Live pace calculation
    document.getElementById('runDistance').addEventListener('input', updatePaceDisplay);
    document.getElementById('runDuration').addEventListener('input', updatePaceDisplay);

    // Duration auto-format
    document.getElementById('runDuration').addEventListener('keydown', runDurationKeydown);

    // Effort slider
    const effortSlider = document.getElementById('runEffort');
    effortSlider.addEventListener('input', () => updateEffortLabel(effortSlider.value));
    updateEffortLabel(effortSlider.value);

    // More details toggle
    document.getElementById('runMoreToggle').addEventListener('click', () => {
      const details = document.getElementById('runMoreDetails');
      const btn = document.getElementById('runMoreToggle');
      const open = !details.hidden;
      details.hidden = open;
      btn.textContent = (open ? '▸' : '▾') + ' MORE DETAILS';
    });

    // Splits
    document.getElementById('runAddSplitBtn').addEventListener('click', addSplitRow);

    // Quick same as last
    document.getElementById('runQuickSame').addEventListener('click', runQuickSame);

    // Save — attached BEFORE switchRunTab so it's always wired regardless of tab restore
    document.getElementById('runSaveBtn').addEventListener('click', saveRun);

    // Recent runs click → history tab
    document.getElementById('runRecentList').addEventListener('click', e => {
      const card = e.target.closest('.run-card[data-id]');
      if (card) switchRunTab('history');
    });

    // Restore saved sub-tab LAST (after all listeners are attached)
    const savedRunTab = localStorage.getItem('gym:run_tab') || 'log';
    switchRunTab(savedRunTab);

    // Saisie manuelle distance/durée : on n'écrase plus avec les intervalles
    ['runDistance', 'runDuration'].forEach(id => document.getElementById(id).addEventListener('input', e => {
      if (e.isTrusted) e.target.dataset.manual = '1';
    }));
    initRunCardioExtras().catch(console.error);

    await refreshRunData();
  }

  function switchRunTab(name) {
    localStorage.setItem('gym:run_tab', name);
    document.querySelectorAll('.run-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('[data-run-panel]').forEach(p => { p.hidden = p.dataset.runPanel !== name; });
    if (name === 'history')   { ensureHistoryInited(); rhPopulateFilters(); rhLoad(true); }
    if (name === 'analytics') initAnalyticsTab();
    if (name === 'races')     initRacesTab();
    if (name === 'shoes')     initShoesTab();
    if (name === 'routes')    initRoutesTab();
  }

  async function refreshRunData() {
    const mod = await getRunMod();
    try {
      [_runShoes, _runRoutes] = await Promise.all([mod.loadShoes(), mod.loadRoutes()]);
    } catch (e) { console.error('Running load error:', e); return; }
    populateRunSelects();
    renderRecentRuns();
  }

  function populateRunSelects() {
    const shoeEl = document.getElementById('runShoe');
    const routeEl = document.getElementById('runRoute');
    const prevShoe = shoeEl.value;
    const prevRoute = routeEl.value;

    shoeEl.innerHTML = '<option value="">Aucune paire</option>' +
      _runShoes.filter(s => !s.retired).map(s =>
        `<option value="${escHtml(s.id)}">${escHtml(s.name)}${s.brand ? ' · ' + escHtml(s.brand) : ''}</option>`
      ).join('');
    if (prevShoe) shoeEl.value = prevShoe;

    routeEl.innerHTML = '<option value="">Aucun parcours</option>' +
      _runRoutes.map(r =>
        `<option value="${escHtml(r.id)}">${escHtml(r.name)}${r.distance_km ? ' (' + r.distance_km + 'km)' : ''}</option>`
      ).join('');
    if (prevRoute) routeEl.value = prevRoute;
  }

  async function renderRecentRuns() {
    const mod = await getRunMod();
    let sessions;
    try { sessions = await mod.loadRecentSessions(5); }
    catch (e) { return; }

    const el = document.getElementById('runRecentList');
    const btn = document.getElementById('runQuickSame');

    if (!sessions.length) {
      el.innerHTML = '<div class="run-empty">Aucune course notée.</div>';
      btn.classList.add('hidden');
      return;
    }

    btn.classList.remove('hidden');
    el.innerHTML = sessions.map(s => runCardHtml(s)).join('');
  }

  function runCardHtml(s) {
    const mod = _runMod;
    const dist = s.distance_km ? parseFloat(s.distance_km).toFixed(2) + ' km' : '—';
    const pace = mod ? mod.formatPace(s.pace_sec_per_km) : '—';
    const dur  = mod ? mod.formatDuration(s.duration_sec) : '—';
    const shoe = s.running_shoes ? s.running_shoes.name : '';
    const route = s.running_routes ? s.running_routes.name : '';
    const meta = [dur, pace, shoe, route].filter(Boolean).join(' · ');
    const effort = s.effort || 0;
    const dots = Array.from({length: 10}, (_, i) => {
      const cls = i < effort ? (effort >= 8 ? 'filled bad' : effort >= 6 ? 'filled warn' : 'filled') : '';
      return `<span class="run-dot ${cls}"></span>`;
    }).join('');
    const typeLabel = s.run_type ? s.run_type.replace('_', ' ') : '';

    return `<div class="run-card" data-id="${escHtml(s.id)}">
      <div class="run-card-date">${escHtml(s.started_at)}</div>
      <div class="run-card-main">${escHtml(dist)}</div>
      <div class="run-card-meta">${escHtml(meta)}</div>
      ${effort ? `<div class="run-card-effort">${dots}</div>` : ''}
      <div class="run-card-badge">${escHtml(typeLabel)}</div>
    </div>`;
  }

  function updatePaceDisplay() {
    const mod = _runMod;
    if (!mod) return;
    const dist = parseFloat(document.getElementById('runDistance').value) || 0;
    const durStr = document.getElementById('runDuration').value;
    const dur = mod.parseDurationInput(durStr) || 0;
    const pace = (dist > 0 && dur > 0) ? mod.calcPace(dist, dur) : null;
    const el = document.getElementById('runPaceVal');
    el.textContent = pace ? mod.formatPace(pace) : '—';
    document.getElementById('runPaceCard').style.opacity = pace ? '1' : '0.5';
    updateRunKcalEstimate();
  }

  function updateEffortLabel(val) {
    const n = parseInt(val) || 0;
    document.getElementById('runEffortNum').textContent = n || '—';
    document.getElementById('runEffortLabel').textContent = EFFORT_LABELS[n] || '';
  }

  function runDurationKeydown(e) {
    // Allow control keys
    if (['Backspace','Delete','ArrowLeft','ArrowRight','Tab'].includes(e.key)) return;
    if (!/^\d$/.test(e.key)) { e.preventDefault(); return; }
    // After typing, auto-insert colons
    const input = e.currentTarget;
    // Let the digit land, then format on next microtask
    setTimeout(() => {
      let digits = input.value.replace(/\D/g, '').slice(0, 6);
      let formatted = '';
      if (digits.length <= 2) {
        formatted = digits;
      } else if (digits.length <= 4) {
        formatted = digits.slice(0,2) + ':' + digits.slice(2);
      } else {
        formatted = digits.slice(0,2) + ':' + digits.slice(2,4) + ':' + digits.slice(4,6);
      }
      input.value = formatted;
      updatePaceDisplay();
    }, 0);
  }

  function addSplitRow() {
    const list = document.getElementById('runSplitsList');
    const km = list.children.length + 1;
    _runSplits.push({ km, pace: '' });
    const idx = _runSplits.length - 1;
    const row = document.createElement('div');
    row.className = 'run-split-row';
    row.dataset.idx = idx;
    row.innerHTML = `
      <span class="run-split-km">km ${km}</span>
      <input class="run-split-pace" type="text" placeholder="5:30" inputmode="numeric" data-idx="${idx}">
      <button class="run-split-rm" title="Retirer" data-idx="${idx}">✕</button>`;
    list.appendChild(row);

    row.querySelector('.run-split-pace').addEventListener('input', e => {
      _runSplits[parseInt(e.target.dataset.idx)].pace = e.target.value;
    });
    row.querySelector('.run-split-rm').addEventListener('click', e => {
      const i = parseInt(e.target.dataset.idx);
      _runSplits.splice(i, 1);
      renderSplits();
    });
  }

  function renderSplits() {
    const list = document.getElementById('runSplitsList');
    list.innerHTML = '';
    _runSplits.forEach((sp, idx) => {
      const row = document.createElement('div');
      row.className = 'run-split-row';
      row.dataset.idx = idx;
      row.innerHTML = `
        <span class="run-split-km">km ${sp.km}</span>
        <input class="run-split-pace" type="text" placeholder="5:30" inputmode="numeric" value="${escHtml(sp.pace)}" data-idx="${idx}">
        <button class="run-split-rm" title="Retirer" data-idx="${idx}">✕</button>`;
      list.appendChild(row);

      row.querySelector('.run-split-pace').addEventListener('input', e => {
        _runSplits[parseInt(e.target.dataset.idx)].pace = e.target.value;
      });
      row.querySelector('.run-split-rm').addEventListener('click', e => {
        const i = parseInt(e.target.dataset.idx);
        _runSplits.splice(i, 1);
        renderSplits();
      });
    });
  }

  async function runQuickSame() {
    const mod = await getRunMod();
    const recent = await mod.loadRecentSessions(1);
    if (!recent.length) return;
    const s = recent[0];
    document.getElementById('runDate').value = TZ.todayStr();
    document.getElementById('runDistance').value = s.distance_km || '';
    document.getElementById('runDuration').value = s.duration_sec
      ? mod.formatDuration(s.duration_sec).replace(/^(\d:\d{2}:\d{2})$/, '0$1')
      : '';
    document.getElementById('runType').value = s.run_type || 'easy';
    if (s.effort) document.getElementById('runEffort').value = s.effort;
    updateEffortLabel(document.getElementById('runEffort').value);
    if (s.shoe_id) document.getElementById('runShoe').value = s.shoe_id;
    if (s.route_id) document.getElementById('runRoute').value = s.route_id;
    updatePaceDisplay();
    showRunToast('Pre-filled from last run — adjust and save!', false);
  }

  function showRunToast(msg, isPR = false) {
    const el = document.getElementById('runToast');
    el.textContent = msg;
    el.style.borderColor = isPR ? 'rgba(234,179,8,0.5)' : 'rgba(61,208,255,0.35)';
    el.style.color = isPR ? '#FF8A6E' : 'var(--good)';
    el.classList.add('show');
    clearTimeout(_runToastTimer);
    _runToastTimer = setTimeout(() => el.classList.remove('show'), isPR ? 4000 : 2500);
  }

  async function saveRun() {
    if (_runSaving) return;
    const mod = await getRunMod();

    const dist  = parseFloat(document.getElementById('runDistance').value) || 0;
    const durStr = document.getElementById('runDuration').value;
    const dur   = mod.parseDurationInput(durStr) || 0;

    if (!dist || dist <= 0) { showRunToast('Enter a distance to save.', false); return; }
    if (!dur || dur <= 0)   { showRunToast('Enter a duration to save.', false); return; }

    _runSaving = true;
    document.getElementById('runSaveBtn').disabled = true;
    document.getElementById('runSaveBtn').textContent = 'SAVING…';

    try {
      const pace = mod.calcPace(dist, dur);
      const shoe_id  = document.getElementById('runShoe').value || null;
      const route_id = document.getElementById('runRoute').value || null;
      const effort   = parseInt(document.getElementById('runEffort').value) || null;

      // Calories estimées selon le poids actuel (intervalles : équations ACSM vitesse/pente)
      let calories = null;
      try {
        await cdoLoadWeight();
        calories = runKcalEstimate();
      } catch (_) {}

      // Build splits array
      const splits = _runSplits
        .filter(sp => sp.pace.trim())
        .map((sp, i) => ({ km: i + 1, pace_sec: mod.parsePaceInput(sp.pace) }))
        .filter(sp => sp.pace_sec);

      const session = await mod.addSession({
        started_at:      document.getElementById('runDate').value,
        distance_km:     dist,
        duration_sec:    dur,
        pace_sec_per_km: pace,
        run_type:        document.getElementById('runType').value,
        effort,
        avg_hr:          parseInt(document.getElementById('runAvgHR').value) || null,
        max_hr:          parseInt(document.getElementById('runMaxHR').value) || null,
        elevation_m:     parseFloat(document.getElementById('runElevation').value) || null,
        cadence:         parseInt(document.getElementById('runCadence').value) || null,
        temperature:     parseFloat(document.getElementById('runTemp').value) || null,
        humidity:        null,
        conditions:      document.getElementById('runConditions').value || null,
        wind_speed_kmh:  parseFloat(document.getElementById('runWind').value) || null,
        splits,
        notes:           document.getElementById('runNotes').value.trim() || null,
        shoe_id,
        route_id,
        calories_burned: calories,
        ...runCardioFields(),
      });

      // Course ≥ 5 km → coche automatique de l'habitude RUN / CARDIO 5 km
      const cardioChecked = await runAfterSaved(session).catch(e => { console.warn(e); return false; });

      // Post-save: shoe mileage + route counter + PR check (parallel)
      const [newPRs] = await Promise.all([
        mod.checkAndUpdatePRs(session),
        shoe_id  ? mod.incrementShoeMileage(shoe_id, dist)    : Promise.resolve(),
        route_id ? mod.incrementRouteTimesRun(route_id)       : Promise.resolve(),
      ]);

      // Reload shoe/route data (totals changed)
      [_runShoes, _runRoutes] = await Promise.all([mod.loadShoes(), mod.loadRoutes()]);
      populateRunSelects();

      // Reset form
      resetRunForm();
      await renderRecentRuns();

      // Toast: show PRs first, then generic success
      if (newPRs.length) {
        const labels = { '1K':'1K','1mile':'1 Mile','5K':'5K','10K':'10K','HalfMarathon':'Half Marathon','Marathon':'Marathon' };
        for (const pr of newPRs) {
          const t = mod.formatDuration(pr.time_sec);
          showRunToast(`Nouveau record ${labels[pr.label] || pr.label} : ${t}`, true);
          await new Promise(r => setTimeout(r, 1500));
        }
      } else {
        showRunToast(cardioChecked ? 'Course enregistrée · ✓ RUN / CARDIO coché' : 'Course enregistrée');
      }

    } catch (e) {
      console.error('Save run error:', e);
      showRunToast('Erreur : ' + e.message, false);
    } finally {
      _runSaving = false;
      document.getElementById('runSaveBtn').disabled = false;
      document.getElementById('runSaveBtn').textContent = 'Enregistrer la course';
    }
  }

  function resetRunForm() {
    document.getElementById('runDate').value = TZ.todayStr();
    document.getElementById('runDistance').value = '';
    document.getElementById('runDuration').value = '';
    document.getElementById('runAvgHR').value = '';
    document.getElementById('runMaxHR').value = '';
    document.getElementById('runElevation').value = '';
    document.getElementById('runCadence').value = '';
    document.getElementById('runTemp').value = '';
    document.getElementById('runConditions').value = '';
    document.getElementById('runWind').value = '';
    document.getElementById('runNotes').value = '';
    document.getElementById('runEffort').value = 5;
    updateEffortLabel(5);
    document.getElementById('runPaceVal').textContent = '—';
    document.getElementById('runPaceCard').style.opacity = '0.5';
    _runSplits = [];
    document.getElementById('runSplitsList').innerHTML = '';
    document.getElementById('runMoreDetails').hidden = true;
    document.getElementById('runMoreToggle').textContent = '▸ MORE DETAILS';
  }

  function ensureHistoryInited() {
    if (_runHistInitDone) return;
    _runHistInitDone = true;

    document.getElementById('rhFilterType').addEventListener('change',  () => rhLoad(true));
    document.getElementById('rhFilterShoe').addEventListener('change',  () => rhLoad(true));
    document.getElementById('rhFilterRoute').addEventListener('change', () => rhLoad(true));
    document.getElementById('rhFromDate').addEventListener('change',    () => rhLoad(true));
    document.getElementById('rhToDate').addEventListener('change',      () => rhLoad(true));
    document.getElementById('rhFilterClear').addEventListener('click',  rhClearFilters);
    document.getElementById('rhLoadMore').addEventListener('click',     () => rhLoad(false));
    document.getElementById('rhDetailBack').addEventListener('click',   rhHideDetail);
    document.getElementById('rhList').addEventListener('click', e => {
      const row = e.target.closest('.rh-row[data-id]');
      if (row) rhShowDetail(row.dataset.id);
    });
    document.getElementById('rhDetailContent').addEventListener('click', async e => {
      if (e.target.closest('#rhDetEditBtn')) {
        showRunToast('La modification n’est pas encore possible.');
      }
      if (e.target.closest('#rhDetDeleteBtn')) {
        const id = e.target.closest('#rhDetDeleteBtn').dataset.id;
        if (!id) return;
        if (!confirm('Supprimer cette course ?')) return;
        const mod = await getRunMod();
        try { await mod.deleteSession(id); } catch (err) { alert(err.message); return; }
        rhHideDetail();
        rhLoad(true);
        renderRecentRuns();
        showRunToast('Run deleted.');
      }
    });

    // Populate filter dropdowns with current shoes/routes
    rhPopulateFilters();
  }

  function rhPopulateFilters() {
    const shoeEl  = document.getElementById('rhFilterShoe');
    const routeEl = document.getElementById('rhFilterRoute');
    const prevS = shoeEl.value, prevR = routeEl.value;
    shoeEl.innerHTML = '<option value="">Toutes les paires</option>' +
      _runShoes.map(s => `<option value="${escHtml(s.id)}">${escHtml(s.name)}</option>`).join('');
    routeEl.innerHTML = '<option value="">Tous les parcours</option>' +
      _runRoutes.map(r => `<option value="${escHtml(r.id)}">${escHtml(r.name)}</option>`).join('');
    if (prevS) shoeEl.value = prevS;
    if (prevR) routeEl.value = prevR;
  }

  async function rhLoad(reset = true) {
    if (reset) { _rhOffset = 0; _rhSessions = []; }
    const mod = await getRunMod();
    const params = {
      limit: RH_PAGE, offset: _rhOffset,
      run_type:  document.getElementById('rhFilterType').value  || undefined,
      shoe_id:   document.getElementById('rhFilterShoe').value  || undefined,
      route_id:  document.getElementById('rhFilterRoute').value || undefined,
      from_date: document.getElementById('rhFromDate').value    || undefined,
      to_date:   document.getElementById('rhToDate').value      || undefined,
    };
    let page;
    try { page = await mod.loadSessions(params); } catch (e) { console.error(e); return; }

    if (reset) {
      _rhSessions = page;
      document.getElementById('rhList').innerHTML = '';
    } else {
      _rhSessions = _rhSessions.concat(page);
    }
    _rhOffset += page.length;

    rhRenderList(reset);
    document.getElementById('rhLoadMore').classList.toggle('hidden', page.length < RH_PAGE);
  }

  function rhRenderList(reset) {
    const el = document.getElementById('rhList');
    if (!_rhSessions.length) {
      el.innerHTML = '<div class="run-empty">Aucune course ne correspond à ces filtres.</div>';
      return;
    }
    const rows = _rhSessions.map(s => {
      const mod = _runMod;
      const dist = s.distance_km == null ? '—' : parseFloat(s.distance_km).toFixed(2) + ' km';
      const dur  = mod ? mod.formatDuration(s.duration_sec) : '';
      const pace = mod ? mod.formatPace(s.pace_sec_per_km)  : '';
      const shoe = s.running_shoes  ? ' · ' + s.running_shoes.name  : '';
      const route= s.running_routes ? ' · ' + s.running_routes.name : '';
      const meta = [dur, pace].filter(Boolean).join(' · ') + shoe + route;
      const type = (s.run_type || '').replace('_',' ');
      return `<div class="rh-row" data-id="${escHtml(s.id)}">
        <div class="rh-row-date">${escHtml(s.started_at)}</div>
        <div class="rh-row-main">${escHtml(dist)}</div>
        <div class="rh-row-meta">${escHtml(meta)}</div>
        <div class="rh-row-badge">${escHtml(type)}</div>
      </div>`;
    });

    if (reset) el.innerHTML = rows.join('');
    else el.insertAdjacentHTML('beforeend', rows.join(''));
  }

  async function rhShowDetail(id) {
    const mod = await getRunMod();
    let s;
    try { s = await mod.loadSession(id); } catch (e) { return; }

    const dist = s.distance_km == null ? '—' : parseFloat(s.distance_km).toFixed(2);
    const dur  = mod.formatDuration(s.duration_sec);
    const pace = mod.formatPace(s.pace_sec_per_km);
    const shoe = s.running_shoes  ? s.running_shoes.name  + (s.running_shoes.brand ? ' · ' + s.running_shoes.brand : '') : '—';
    const route= s.running_routes ? s.running_routes.name : '—';
    const effort = s.effort || 0;
    const effortDots = Array.from({length:10},(_,i)=>`<span class="run-dot ${i<effort?(effort>=8?'filled bad':effort>=6?'filled warn':'filled'):''}"></span>`).join('');

    // Splits table
    let splitsHtml = '';
    const splits = Array.isArray(s.splits) ? s.splits : [];
    if (splits.length) {
      let cum = 0;
      splitsHtml = `<div class="rh-det-section">
        <div class="rh-det-section-title">Km par km</div>
        <table class="rh-splits-table">
          <thead><tr><th>KM</th><th>Allure</th><th>Cumul</th></tr></thead>
          <tbody>${splits.map((sp, i) => {
            cum += sp.pace_sec || 0;
            return `<tr><td>${i+1}</td><td>${escHtml(mod.formatPace(sp.pace_sec))}</td><td>${escHtml(mod.formatDuration(cum))}</td></tr>`;
          }).join('')}</tbody>
        </table>
      </div>`;
    }

    // Comparison to previous run on same route
    let compareHtml = '';
    if (s.route_id) {
      try {
        const prev = await mod.loadSessions({ route_id: s.route_id, limit: 2 });
        const other = prev.find(p => p.id !== s.id);
        if (other && other.pace_sec_per_km && s.pace_sec_per_km) {
          const diff = s.pace_sec_per_km - other.pace_sec_per_km;
          const cls = diff < 0 ? 'better' : diff > 0 ? 'worse' : 'same';
          const sign = diff < 0 ? '▲ ' : diff > 0 ? '▼ ' : '';
          const absDiff = mod.formatPace(Math.abs(diff));
          compareHtml = `<div class="rh-det-section"><div class="rh-compare-bar">
            <div class="rh-compare-label">vs prev run on ${escHtml(route)}</div>
            <div class="rh-compare-diff ${cls}">${sign}${absDiff}/km ${cls === 'better' ? 'faster' : cls === 'worse' ? 'slower' : 'same pace'}</div>
          </div></div>`;
        }
      } catch (_) {}
    }

    const conditions = [
      s.conditions, s.temperature != null ? s.temperature + '°C' : null,
      s.wind_speed_kmh != null ? s.wind_speed_kmh + ' km/h wind' : null,
    ].filter(Boolean).join(' · ');

    document.getElementById('rhDetailContent').innerHTML = `
      <div class="rh-det-hero">
        <div class="rh-det-dist">${escHtml(dist)} km</div>
        <div class="rh-det-pace">${escHtml(pace)}</div>
        <div class="rh-det-stats">
          <div class="rh-det-stat"><div class="rh-det-stat-val">${escHtml(dur)}</div><div class="rh-det-stat-lbl">Durée</div></div>
          <div class="rh-det-stat"><div class="rh-det-stat-val">${s.avg_hr||'—'}</div><div class="rh-det-stat-lbl">Avg HR</div></div>
          <div class="rh-det-stat"><div class="rh-det-stat-val">${s.elevation_m||'—'}</div><div class="rh-det-stat-lbl">Dénivelé</div></div>
        </div>
      </div>

      ${compareHtml}

      <div class="rh-det-section">
        <div class="rh-det-section-title">Détails</div>
        <div class="rh-det-row"><span class="rh-det-row-k">Date</span><span class="rh-det-row-v">${escHtml(s.started_at)}</span></div>
        <div class="rh-det-row"><span class="rh-det-row-k">Type</span><span class="rh-det-row-v">${escHtml((s.run_type||'').replace('_',' '))}</span></div>
        <div class="rh-det-row"><span class="rh-det-row-k">Effort</span><span class="rh-det-row-v">${effort ? effortDots : '—'}</span></div>
        <div class="rh-det-row"><span class="rh-det-row-k">Souliers</span><span class="rh-det-row-v">${escHtml(shoe)}</span></div>
        <div class="rh-det-row"><span class="rh-det-row-k">Parcours</span><span class="rh-det-row-v">${escHtml(route)}</span></div>
        ${s.cadence ? `<div class="rh-det-row"><span class="rh-det-row-k">Cadence</span><span class="rh-det-row-v">${s.cadence} spm</span></div>` : ''}
        ${s.max_hr  ? `<div class="rh-det-row"><span class="rh-det-row-k">FC max</span><span class="rh-det-row-v">${s.max_hr} bpm</span></div>` : ''}
        ${conditions ? `<div class="rh-det-row"><span class="rh-det-row-k">Conditions</span><span class="rh-det-row-v">${escHtml(conditions)}</span></div>` : ''}
        ${s.calories_burned ? `<div class="rh-det-row"><span class="rh-det-row-k">Calories</span><span class="rh-det-row-v">${s.calories_burned} kcal</span></div>` : ''}
      </div>

      ${splitsHtml}

      ${s.notes ? `<div class="rh-det-section"><div class="rh-det-section-title">Notes</div><div style="font-size:13px;color:var(--text-2);line-height:1.55">${escHtml(s.notes)}</div></div>` : ''}

      <div class="rh-det-actions">
        <button class="rh-det-btn" id="rhDetEditBtn">Modifier</button>
        <button class="rh-det-btn danger" id="rhDetDeleteBtn" data-id="${escHtml(s.id)}">Supprimer</button>
      </div>`;

    document.getElementById('rhDetail').classList.remove('hidden');
    document.getElementById('rhList').style.display = 'none';
    document.querySelector('.rh-filters')?.closest('[data-run-panel="history"]')
      ?.querySelectorAll('.rh-filters, #rhLoadMore').forEach(el => el.style.display = 'none');
  }

  function rhHideDetail() {
    document.getElementById('rhDetail').classList.add('hidden');
    document.getElementById('rhList').style.display = '';
    document.querySelectorAll('.rh-filters').forEach(el => el.style.display = '');
    document.getElementById('rhLoadMore').style.display = '';
  }

  function rhClearFilters() {
    document.getElementById('rhFilterType').value  = '';
    document.getElementById('rhFilterShoe').value  = '';
    document.getElementById('rhFilterRoute').value = '';
    document.getElementById('rhFromDate').value    = '';
    document.getElementById('rhToDate').value      = '';
    rhLoad(true);
  }

  // ── ANALYTICS TAB ──────────────────────────────────────────

  async function initAnalyticsTab() {
    if (_ranInitDone) { await refreshAnalytics(); return; }
    _ranInitDone = true;
    await refreshAnalytics();
  }

  async function refreshAnalytics() {
    const mod = await getRunMod();
    let chartSessions, acwrSessions, allSessions;
    try {
      [chartSessions, acwrSessions] = await Promise.all([
        mod.loadSessionsForCharts(),
        mod.loadSessionsForACWR(),
      ]);
      // For stats cards we also need total year km (load all year)
      const yearStart = new Date().getFullYear() + '-01-01';
      const { data } = await (await import('../supabase.js')).supabase
        .from('running_sessions')
        .select('started_at, distance_km')
        .gte('started_at', yearStart);
      allSessions = data || [];
    } catch (e) { console.error('Analytics load error:', e); return; }

    renderStatsCards(acwrSessions, chartSessions, allSessions, mod);
    renderACWR(acwrSessions, mod);
    renderWeeklyChart(chartSessions, mod);
    renderPaceChart(chartSessions, mod);
    renderDonut(chartSessions);
  }

  function renderStatsCards(acwrSessions, chartSessions, allSessions, mod) {
    // This week (Mon–Sun)
    const today = TZ.nowLocal();
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    monday.setHours(0,0,0,0);

    let weekKm = 0, monthKm = 0, yearKm = 0, longest = 0;
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

    acwrSessions.forEach(s => {
      const d = new Date(s.started_at);
      const km = parseFloat(s.distance_km) || 0;
      if (d >= monday) weekKm += km;
      if (d >= monthStart) monthKm += km;
    });
    allSessions.forEach(s => {
      yearKm += parseFloat(s.distance_km) || 0;
    });
    chartSessions.forEach(s => {
      longest = Math.max(longest, parseFloat(s.distance_km) || 0);
    });

    // Streak: consecutive days with at least one run
    const runDates = new Set([...acwrSessions, ...chartSessions].map(s => s.started_at));
    let streak = 0;
    // Check today or yesterday first (fuseau America/Toronto)
    const todayStr = TZ.todayStr();
    const yestStr = TZ.addDays(todayStr, -1);
    if (runDates.has(todayStr) || runDates.has(yestStr)) {
      let cur = runDates.has(todayStr) ? todayStr : yestStr;
      while (runDates.has(cur)) {
        streak++;
        cur = TZ.addDays(cur, -1);
      }
    }

    // Best 5K equivalent from PRs
    const best5kEl = document.getElementById('ranStatBest5k');
    mod.loadPRs().then(prs => {
      const pr5k = prs.find(p => p.distance_label === '5K');
      best5kEl.textContent = pr5k ? mod.formatDuration(pr5k.time_sec) : '—';
    }).catch(() => {});

    document.getElementById('ranStatWeek').textContent    = weekKm.toFixed(1);
    document.getElementById('ranStatMonth').textContent   = monthKm.toFixed(1);
    document.getElementById('ranStatYear').textContent    = yearKm.toFixed(1);
    document.getElementById('ranStatLongest').textContent = longest.toFixed(1) + ' km';
    document.getElementById('ranStatStreak').textContent  = streak + (streak > 1 ? ' jours' : ' jour');
  }

  function renderACWR(sessions, mod) {
    const { acute, chronic, ratio, zone } = mod.computeACWR(sessions);
    const badge  = document.getElementById('ranAcwrBadge');
    const needle = document.getElementById('ranAcwrNeedle');
    const desc   = document.getElementById('ranAcwrDesc');

    if (zone === 'insufficient') {
      badge.textContent = '—';
      badge.className = 'ran-acwr-badge';
      desc.textContent = 'Il faut au moins 14 jours de courses pour calculer la charge.';
      needle.style.left = '0%';
      return;
    }

    badge.textContent = ratio.toFixed(2);
    badge.className = 'ran-acwr-badge ' + ({ detraining:'gray', optimal:'green', caution:'orange', danger:'red' }[zone] || '');

    // Map ratio 0–2.0 → 0–100% on the bar
    const pct = Math.min(100, Math.max(0, (ratio / 2.0) * 100));
    needle.style.left = pct + '%';

    const zoneLabels = {
      detraining: `Detraining — Acute: ${acute.toFixed(1)} km / Chronic avg: ${chronic.toFixed(1)} km/wk`,
      optimal:    `Optimal zone — Acute: ${acute.toFixed(1)} km / Chronic avg: ${chronic.toFixed(1)} km/wk`,
      caution:    `Caution — training load rising quickly (${acute.toFixed(1)} km this week vs ${chronic.toFixed(1)} km/wk avg)`,
      danger:     `High injury risk — reduce volume this week (${acute.toFixed(1)} km vs ${chronic.toFixed(1)} km/wk avg)`,
    };
    desc.textContent = zoneLabels[zone] || '';
  }

  function renderWeeklyChart(sessions, mod) {
    const weeks = mod.computeWeeklyKm(sessions);
    const svg = document.getElementById('ranWeeklyChart');
    const W = 520, H = 120, padT = 12, padB = 28, padL = 8, padR = 8;
    const chartH = H - padT - padB;
    const chartW = W - padL - padR;
    const maxKm = Math.max(...weeks.map(w => w.km), 1);
    const colW = chartW / weeks.length;

    let bars = '', labels = '', avgLine = '';
    const avg7 = [];

    const cs = getComputedStyle(document.documentElement);
    const clrT3 = cs.getPropertyValue('--text-3').trim();
    const clrBorder = cs.getPropertyValue('--border').trim();
    weeks.forEach((w, i) => {
      const barH = (w.km / maxKm) * chartH;
      const x = padL + i * colW;
      const y = padT + chartH - barH;
      const isLast = i === weeks.length - 1;
      bars += `<rect x="${x + 3}" y="${y}" width="${colW - 6}" height="${barH}"
        fill="${isLast ? 'rgba(61,208,255,0.55)' : clrBorder}"
        rx="2"/>`;
      if (w.km > 0) bars += `<text x="${x + colW/2}" y="${y - 3}" text-anchor="middle"
        font-family="monospace" font-size="8" fill="${clrT3}">${w.km}</text>`;
      // 7-week rolling average
      const window7 = weeks.slice(Math.max(0, i - 6), i + 1).map(v => v.km);
      avg7.push(window7.reduce((a, b) => a + b, 0) / window7.length);

      if (i % 3 === 0 || isLast) {
        labels += `<text x="${x + colW/2}" y="${H - 4}" text-anchor="middle"
          font-family="monospace" font-size="8" fill="${clrT3}">${w.label}</text>`;
      }
    });

    // Rolling avg line
    const avgPts = avg7.map((v, i) => {
      const x = padL + i * colW + colW / 2;
      const y = padT + chartH - (v / maxKm) * chartH;
      return `${x},${y}`;
    }).join(' ');
    avgLine = `<polyline points="${avgPts}" fill="none" stroke="rgba(61,208,255,0.6)" stroke-width="1.5" stroke-dasharray="4,2"/>`;

    svg.innerHTML = bars + avgLine + labels;
    document.getElementById('ranWeeklyLegend').innerHTML =
      `<span class="ran-legend-item"><span class="ran-legend-dot" style="background:${clrBorder}"></span>Km par semaine</span>` +
      `<span class="ran-legend-item"><span class="ran-legend-dot" style="background:rgba(61,208,255,0.6);width:12px;height:2px;border-radius:0"></span>moyenne 7 semaines</span>`;
  }

  function renderPaceChart(sessions, mod) {
    const weeks = mod.computePaceByWeek(sessions);
    const svg = document.getElementById('ranPaceChart');
    const W = 520, H = 120, padT = 12, padB = 28, padL = 8, padR = 8;
    const chartH = H - padT - padB;
    const chartW = W - padL - padR;
    const colW = chartW / weeks.length;

    // Find pace bounds (note: higher pace_sec = slower, so we invert the Y axis)
    const allPaces = weeks.flatMap(w => [w.easyPace, w.tempoPace, w.pace_sec].filter(Boolean));
    const clrT3p = getComputedStyle(document.documentElement).getPropertyValue('--text-3').trim();
    if (!allPaces.length) {
      svg.innerHTML = `<text x="${W/2}" y="${H/2}" text-anchor="middle" font-family="monospace" font-size="11" fill="${clrT3p}">Pas encore d’allure</text>`;
      return;
    }
    const minPace = Math.min(...allPaces) - 30;
    const maxPace = Math.max(...allPaces) + 30;
    const range = maxPace - minPace || 1;

    const toY = pace => padT + ((pace - minPace) / range) * chartH; // slower = higher Y

    const makeLine = (data, color) => {
      const pts = data.map((w, i) => {
        if (!w) return null;
        const x = padL + i * colW + colW / 2;
        const y = toY(w);
        return `${x},${y}`;
      }).filter(Boolean);
      if (pts.length < 2) return '';
      return `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
    };

    let labels = '';
    weeks.forEach((w, i) => {
      if (i % 3 === 0 || i === weeks.length - 1) {
        labels += `<text x="${padL + i*colW + colW/2}" y="${H - 4}" text-anchor="middle"
          font-family="monospace" font-size="8" fill="${clrT3p}">${w.label}</text>`;
      }
    });

    // Value labels on last data point
    let valueLabels = '';
    const lastEasy  = [...weeks].reverse().find(w => w.easyPace);
    const lastTempo = [...weeks].reverse().find(w => w.tempoPace);
    if (lastEasy) {
      const i = weeks.lastIndexOf(lastEasy);
      valueLabels += `<text x="${padL + i*colW + colW/2}" y="${toY(lastEasy.easyPace) - 4}"
        text-anchor="middle" font-family="monospace" font-size="8" fill="rgba(61,208,255,0.8)">${mod.formatPace(lastEasy.easyPace)}</text>`;
    }
    if (lastTempo) {
      const i = weeks.lastIndexOf(lastTempo);
      valueLabels += `<text x="${padL + i*colW + colW/2}" y="${toY(lastTempo.tempoPace) - 4}"
        text-anchor="middle" font-family="monospace" font-size="8" fill="rgba(255,138,110,0.8)">${mod.formatPace(lastTempo.tempoPace)}</text>`;
    }

    svg.innerHTML =
      makeLine(weeks.map(w => w.easyPace), 'rgba(61,208,255,0.7)') +
      makeLine(weeks.map(w => w.tempoPace), 'rgba(255,138,110,0.7)') +
      makeLine(weeks.map(w => w.pace_sec),  clrT3p) +
      valueLabels + labels;

    document.getElementById('ranPaceLegend').innerHTML =
      `<span class="ran-legend-item"><span class="ran-legend-dot" style="background:rgba(61,208,255,0.7)"></span>Facile</span>` +
      `<span class="ran-legend-item"><span class="ran-legend-dot" style="background:rgba(255,138,110,0.7)"></span>Tempo / seuil</span>` +
      `<span class="ran-legend-item"><span class="ran-legend-dot" style="background:${clrT3p}"></span>Moyenne des courses</span>`;
  }


  function renderDonut(sessions) {
    const dist = _runMod ? _runMod.computeRunTypeDistribution(sessions) : [];
    const svg  = document.getElementById('ranDonutChart');
    const legend = document.getElementById('ranDonutLegend');
    if (!dist.length) {
      const clrT3d = getComputedStyle(document.documentElement).getPropertyValue('--text-3').trim();
      svg.innerHTML = `<text x="60" y="65" text-anchor="middle" font-family="monospace" font-size="9" fill="${clrT3d}">Aucune donnée</text>`;
      legend.innerHTML = '';
      return;
    }

    const r = 45, cx = 60, cy = 60, thickness = 16;
    const inner = r - thickness;
    let startAngle = -Math.PI / 2;
    let paths = '';

    dist.forEach(d => {
      const angle = (d.pct / 100) * 2 * Math.PI;
      const endAngle = startAngle + angle;
      const x1 = cx + r * Math.cos(startAngle), y1 = cy + r * Math.sin(startAngle);
      const x2 = cx + r * Math.cos(endAngle),   y2 = cy + r * Math.sin(endAngle);
      const ix1 = cx + inner * Math.cos(endAngle),   iy1 = cy + inner * Math.sin(endAngle);
      const ix2 = cx + inner * Math.cos(startAngle), iy2 = cy + inner * Math.sin(startAngle);
      const large = angle > Math.PI ? 1 : 0;
      const color = DONUT_COLORS[d.type] || '#888';
      paths += `<path d="M${x1},${y1} A${r},${r} 0 ${large},1 ${x2},${y2} L${ix1},${iy1} A${inner},${inner} 0 ${large},0 ${ix2},${iy2} Z"
        fill="${color}" opacity="0.85"/>`;
      startAngle = endAngle;
    });

    svg.innerHTML = paths;
    legend.innerHTML = dist.map(d => {
      const color = DONUT_COLORS[d.type] || '#888';
      const label = d.type.replace('_', ' ');
      return `<div class="ran-donut-item">
        <span class="ran-donut-swatch" style="background:${color}"></span>
        <span>${label} ${d.pct}%</span>
      </div>`;
    }).join('');
  }

  // ── RACES TAB ───────────────────────────────────────────────

  async function initRacesTab() {
    if (_raceInitDone) { await refreshRaces(); return; }
    _raceInitDone = true;

    document.getElementById('raceAddBtn').addEventListener('click', () => openRaceModal(null));
    document.getElementById('raceModalClose').addEventListener('click', closeRaceModal);
    document.getElementById('raceModalBg').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeRaceModal();
    });
    document.getElementById('raceModalSave').addEventListener('click', saveRace);
    document.getElementById('predCalcBtn').addEventListener('click', runPredictor);

    document.getElementById('raceUpcomingList').addEventListener('click', e => {
      const btn = e.target.closest('[data-race-action]');
      if (!btn) return;
      const id = btn.dataset.raceId;
      if (btn.dataset.raceAction === 'edit')   openRaceModal(id);
      if (btn.dataset.raceAction === 'delete') deleteRace(id);
    });
    document.getElementById('racePastList').addEventListener('click', e => {
      const btn = e.target.closest('[data-race-action]');
      if (!btn) return;
      const id = btn.dataset.raceId;
      if (btn.dataset.raceAction === 'edit')   openRaceModal(id);
      if (btn.dataset.raceAction === 'delete') deleteRace(id);
    });

    await refreshRaces();
  }

  async function refreshRaces() {
    const mod = await getRunMod();
    try {
      _races = await mod.loadRaces();
    } catch (e) { console.error('Races load error:', e); return; }
    renderUpcomingRaces();
    renderPastRaces();
    renderPRBoard();
  }

  function raceCountdown(dateStr) {
    const today = TZ.nowLocal(); today.setHours(0,0,0,0);
    const race  = new Date(dateStr + 'T00:00:00');
    const days  = Math.round((race - today) / 86400000);
    if (days < 0)  return { label: Math.abs(days) + ' days ago', cls: 'past' };
    if (days === 0) return { label: 'Aujourd’hui', cls: 'soon' };
    if (days <= 30) return { label: 'dans ' + days + ' jours', cls: 'soon' };
    return { label: 'dans ' + days + ' jours', cls: '' };
  }

  function raceReadiness(race, acwrData) {
    // Simple heuristic: green if ACWR optimal + upcoming within 90 days,
    // yellow if caution/detraining, red if danger or no training data
    if (!acwrData || acwrData.zone === 'insufficient')
      return { cls: 'yellow', label: 'Pas assez de données' };
    if (acwrData.zone === 'danger')
      return { cls: 'red',    label: 'Réduis la charge avant la course' };
    if (acwrData.zone === 'caution')
      return { cls: 'yellow', label: 'Load rising — monitor carefully' };
    if (acwrData.zone === 'detraining')
      return { cls: 'yellow', label: 'Augmente ton volume d’entraînement' };
    return { cls: 'green', label: 'Charge d’entraînement correcte' };
  }

  async function renderUpcomingRaces() {
    const mod = await getRunMod();
    const today = TZ.todayStr();
    const upcoming = _races.filter(r => r.race_date >= today);
    const el = document.getElementById('raceUpcomingList');

    if (!upcoming.length) {
      el.innerHTML = '<div class="run-empty">Aucune compétition prévue. Ajoute la première.</div>';
      return;
    }

    // Get ACWR for readiness
    let acwrData = null;
    try {
      const sessions = await mod.loadSessionsForACWR();
      acwrData = mod.computeACWR(sessions);
    } catch (_) {}

    el.innerHTML = upcoming.map(r => {
      const cd = raceCountdown(r.race_date);
      const readiness = raceReadiness(r, acwrData);
      const dist = parseFloat(r.distance_km);
      const distLabel = dist === 42.195 ? 'Marathon' : dist === 21.0975 ? 'Half Marathon'
        : dist === 10 ? '10K' : dist === 5 ? '5K' : dist + ' km';

      const goals = [
        r.goal_a_sec ? `<span class="race-goal-chip a">A: ${mod.formatDuration(r.goal_a_sec)}</span>` : '',
        r.goal_b_sec ? `<span class="race-goal-chip b">B: ${mod.formatDuration(r.goal_b_sec)}</span>` : '',
        r.goal_c_sec ? `<span class="race-goal-chip c">C: ${mod.formatDuration(r.goal_c_sec)}</span>` : '',
      ].filter(Boolean).join('');

      return `<div class="race-card">
        <div class="race-card-hd">
          <div class="race-card-name">${escHtml(r.name)}</div>
          <span class="race-card-countdown ${cd.cls}">${escHtml(cd.label)}</span>
        </div>
        <div class="race-card-meta">${escHtml(r.race_date)} · ${escHtml(distLabel)}</div>
        ${goals ? `<div class="race-card-goals">${goals}</div>` : ''}
        <div class="race-readiness">
          <span class="race-ready-dot ${readiness.cls}"></span>
          <span>${escHtml(readiness.label)}</span>
        </div>
        ${r.notes ? `<div style="font-size:12px;color:var(--text-3);margin-bottom:8px">${escHtml(r.notes)}</div>` : ''}
        <div class="race-card-actions">
          <button class="race-card-act" data-race-action="edit"   data-race-id="${escHtml(r.id)}">Modifier</button>
          <button class="race-card-act danger" data-race-action="delete" data-race-id="${escHtml(r.id)}">Supprimer</button>
        </div>
      </div>`;
    }).join('');
  }

  function renderPastRaces() {
    const today = TZ.todayStr();
    const past  = _races.filter(r => r.race_date < today).sort((a,b) => b.race_date.localeCompare(a.race_date));
    const el = document.getElementById('racePastList');

    if (!past.length) {
      el.innerHTML = '<div class="run-empty">Aucune course terminée.</div>';
      return;
    }

    el.innerHTML = past.map(r => {
      const dist = parseFloat(r.distance_km);
      const distLabel = dist === 42.195 ? 'Marathon' : dist === 21.0975 ? 'Half Marathon'
        : dist === 10 ? '10K' : dist === 5 ? '5K' : dist + ' km';

      let badge = '';
      if (r.actual_time_sec) {
        const t = r.actual_time_sec;
        if      (r.goal_a_sec && t <= r.goal_a_sec) badge = '<span class="race-past-badge a">Objectif A ✓</span>';
        else if (r.goal_b_sec && t <= r.goal_b_sec) badge = '<span class="race-past-badge b">Objectif B ✓</span>';
        else if (r.goal_c_sec && t <= r.goal_c_sec) badge = '<span class="race-past-badge c">Objectif C ✓</span>';
        else                                          badge = '<span class="race-past-badge miss">MISSED GOALS</span>';
      }

      const actualStr = r.actual_time_sec ? (_runMod ? _runMod.formatDuration(r.actual_time_sec) : '') : '—';

      return `<div class="race-past-card">
        <div class="race-past-info">
          <div class="race-past-name">${escHtml(r.name)}</div>
          <div class="race-past-meta">${escHtml(r.race_date)} · ${escHtml(distLabel)} · ${escHtml(actualStr)}</div>
        </div>
        <div class="race-past-badges">
          ${badge}
          <button class="race-card-act" data-race-action="edit"   data-race-id="${escHtml(r.id)}" style="font-size:12px;padding:3px 8px">Modifier</button>
          <button class="race-card-act danger" data-race-action="delete" data-race-id="${escHtml(r.id)}" style="font-size:12px;padding:3px 8px">DEL</button>
        </div>
      </div>`;
    }).join('');
  }

  async function renderPRBoard() {
    const mod = await getRunMod();
    let prs;
    try { prs = await mod.loadPRs(); } catch { prs = []; }
    const prMap = Object.fromEntries(prs.map(p => [p.distance_label, p]));

    const LABELS = { '1K':'1K', '1mile':'1 Mile', '5K':'5K', '10K':'10K', 'HalfMarathon':'Half M', 'Marathon':'Marathon' };
    const el = document.getElementById('racePRGrid');

    el.innerHTML = mod.PR_DISTANCES.map(({ label }) => {
      const pr = prMap[label];
      const dispLabel = LABELS[label] || label;
      if (!pr) return `<div class="race-pr-card empty">
        <div class="race-pr-dist">${escHtml(dispLabel)}</div>
        <div class="race-pr-time">Aucune donnée</div>
      </div>`;
      const pace = pr.time_sec && mod.PR_DISTANCES.find(d=>d.label===label)
        ? mod.formatPace(Math.round(pr.time_sec / mod.PR_DISTANCES.find(d=>d.label===label).km))
        : '';
      return `<div class="race-pr-card">
        <div class="race-pr-dist">${escHtml(dispLabel)}</div>
        <div class="race-pr-time">${escHtml(mod.formatDuration(pr.time_sec))}</div>
        <div class="race-pr-pace">${escHtml(pace)}</div>
        <div class="race-pr-date">${escHtml(pr.set_at || '')}</div>
      </div>`;
    }).join('');
  }

  function openRaceModal(id) {
    const modal = document.getElementById('raceModalBg');
    const editId = document.getElementById('raceEditId');
    editId.value = id || '';

    if (id) {
      const r = _races.find(x => x.id === id);
      if (!r) return;
      document.getElementById('raceModalTitle').textContent = 'Modifier la compétition';
      document.getElementById('raceNameInput').value  = r.name || '';
      document.getElementById('raceDateInput').value  = r.race_date || '';
      document.getElementById('raceDistInput').value  = r.distance_km || '';
      document.getElementById('raceGoalA').value = r.goal_a_sec ? _runMod.formatDuration(r.goal_a_sec) : '';
      document.getElementById('raceGoalB').value = r.goal_b_sec ? _runMod.formatDuration(r.goal_b_sec) : '';
      document.getElementById('raceGoalC').value = r.goal_c_sec ? _runMod.formatDuration(r.goal_c_sec) : '';
      document.getElementById('raceNotesInput').value = r.notes || '';
    } else {
      document.getElementById('raceModalTitle').textContent = 'Ajouter une compétition';
      document.getElementById('raceNameInput').value  = '';
      document.getElementById('raceDateInput').value  = '';
      document.getElementById('raceDistInput').value  = '';
      document.getElementById('raceGoalA').value = '';
      document.getElementById('raceGoalB').value = '';
      document.getElementById('raceGoalC').value = '';
      document.getElementById('raceNotesInput').value = '';
    }
    modal.hidden = false;
  }

  function closeRaceModal() {
    document.getElementById('raceModalBg').hidden = true;
  }

  async function saveRace() {
    const mod  = await getRunMod();
    const name = document.getElementById('raceNameInput').value.trim();
    const date = document.getElementById('raceDateInput').value;
    const dist = parseFloat(document.getElementById('raceDistInput').value);
    if (!name || !date || !dist) { showRunToast('Name, date, and distance required.'); return; }

    const parseGoal = v => {
      const s = (v || '').trim();
      return s ? mod.parseDurationInput(s) : null;
    };

    const fields = {
      name, race_date: date, distance_km: dist,
      goal_a_sec: parseGoal(document.getElementById('raceGoalA').value),
      goal_b_sec: parseGoal(document.getElementById('raceGoalB').value),
      goal_c_sec: parseGoal(document.getElementById('raceGoalC').value),
      notes: document.getElementById('raceNotesInput').value.trim() || null,
    };

    const editId = document.getElementById('raceEditId').value;
    try {
      if (editId) await mod.updateRace(editId, fields);
      else        await mod.addRace(fields);
    } catch (e) { showRunToast('Erreur : ' + e.message); return; }

    closeRaceModal();
    await refreshRaces();
    showRunToast(editId ? 'Compétition modifiée' : 'Compétition ajoutée');
  }

  async function deleteRace(id) {
    if (!confirm('Supprimer cette compétition ?')) return;
    const mod = await getRunMod();
    try { await mod.deleteRace(id); } catch (e) { showRunToast('Erreur : ' + e.message); return; }
    await refreshRaces();
    showRunToast('Race deleted.');
  }

  async function runPredictor() {
    const mod  = await getRunMod();
    const d1   = parseFloat(document.getElementById('predDist').value);
    const t1   = mod.parseDurationInput(document.getElementById('predTime').value);
    if (!d1 || !t1 || d1 <= 0 || t1 <= 0) {
      showRunToast('Enter a valid distance and time.');
      return;
    }

    const vdot = mod.computeVDOT(d1, t1);
    const zones = vdot ? mod.vdotToZonePaces(vdot) : null;

    const targets = [
      { label: '5K',           km: 5.0 },
      { label: '10K',          km: 10.0 },
      { label: 'Half Marathon',km: 21.0975 },
      { label: 'Marathon',     km: 42.195 },
      { label: '1K',           km: 1.0 },
      { label: '1 Mile',       km: 1.60934 },
    ];

    document.getElementById('predResults').hidden = false;
    document.getElementById('predVDOT').textContent = vdot ? `VDOT: ${vdot}` : '';

    document.getElementById('predTable').innerHTML = targets.map(t => {
      const predicted = mod.riegelPredict(d1, t1, t.km);
      const pace = mod.formatPace(Math.round(predicted / t.km));
      return `<div class="race-pred-row">
        <span class="race-pred-label">${escHtml(t.label)}</span>
        <span class="race-pred-val">${escHtml(mod.formatDuration(predicted))} <span style="font-size:12px;color:var(--text-3)">${escHtml(pace)}</span></span>
      </div>`;
    }).join('');

    if (zones) {
      const zoneRows = [
        { name: 'Easy',       pace: zones.easy },
        { name: 'Marathon',   pace: zones.marathon },
        { name: 'Threshold',  pace: zones.threshold },
        { name: 'Interval',   pace: zones.interval },
        { name: 'Repetition', pace: zones.rep },
      ];
      document.getElementById('predZones').innerHTML =
        `<div class="race-pred-zones-title">Zones d’entraînement</div>` +
        zoneRows.map(z => `<div class="race-pred-zone-row">
          <span class="race-pred-zone-name">${escHtml(z.name)}</span>
          <span class="race-pred-zone-pace">${escHtml(mod.formatPace(z.pace))}/km</span>
        </div>`).join('');
    } else {
      document.getElementById('predZones').innerHTML = '';
    }
  }

  // ── SHOES TAB ────────────────────────────────────────────────

  async function initShoesTab() {
    if (_shoeInitDone) { await refreshShoes(); return; }
    _shoeInitDone = true;

    document.getElementById('shoeAddBtn').addEventListener('click', () => openShoeModal(null));
    document.getElementById('shoeModalClose').addEventListener('click', closeShoeModal);
    document.getElementById('shoeModalBg').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeShoeModal();
    });
    document.getElementById('shoeModalSave').addEventListener('click', saveShoe);
    document.getElementById('shoeRetiredToggle').addEventListener('click', () => {
      const list = document.getElementById('shoeRetiredList');
      const btn  = document.getElementById('shoeRetiredToggle');
      list.hidden = !list.hidden;
      btn.textContent = (list.hidden ? '▸' : '▾') + ' RETIRED SHOES';
    });

    document.getElementById('shoeActiveList').addEventListener('click',  e => shoeCardClick(e));
    document.getElementById('shoeRetiredList').addEventListener('click', e => shoeCardClick(e));

    await refreshShoes();
  }

  async function shoeCardClick(e) {
    const btn = e.target.closest('[data-shoe-action]');
    if (!btn) return;
    const id = btn.dataset.shoeId;
    const action = btn.dataset.shoeAction;
    const mod = await getRunMod();

    if (action === 'edit') { openShoeModal(id); return; }
    if (action === 'delete') {
      if (!confirm('Supprimer cette paire ? L’historique des courses est conservé.')) return;
      try { await mod.deleteShoe(id); } catch (err) { showRunToast('Erreur : ' + err.message); return; }
      _runShoes = await mod.loadShoes();
      populateRunSelects();
      renderShoeList();
      showRunToast('Shoe deleted.');
      return;
    }
    if (action === 'retire' || action === 'unretire') {
      try { await mod.updateShoe(id, { retired: action === 'retire' }); }
      catch (err) { showRunToast('Erreur : ' + err.message); return; }
      _runShoes = await mod.loadShoes();
      populateRunSelects();
      renderShoeList();
      showRunToast(action === 'retire' ? 'Paire retirée' : 'Shoe un-retired.');
      return;
    }
    if (action === 'filter') {
      // Switch to history tab filtered by this shoe
      document.getElementById('rhFilterShoe').value = id;
      switchRunTab('history');
    }
  }

  async function refreshShoes() {
    const mod = await getRunMod();
    try { _runShoes = await mod.loadShoes(); } catch (e) { console.error(e); return; }
    populateRunSelects();
    renderShoeList();
  }

  function shoeWearColor(pct) {
    if (pct >= 90) return '#FF8A6E';
    if (pct >= 70) return '#FF8A6E';
    return '#3DD0FF';
  }

  function renderShoeList() {
    const active  = _runShoes.filter(s => !s.retired);
    const retired = _runShoes.filter(s => s.retired);

    const shoeCardHtml = (s) => {
      const total  = parseFloat(s.total_km) || 0;
      const maxKm  = parseFloat(s.max_km)   || 800;
      const pct    = Math.min(100, Math.round((total / maxKm) * 100));
      const color  = shoeWearColor(pct);
      const alertBadge = pct >= 80
        ? `<span class="shoe-alert-badge">${Math.round(total)}/${Math.round(maxKm)} km</span>`
        : '';
      const brand = [s.brand, s.model].filter(Boolean).join(' ');
      const meta  = [
        brand,
        s.purchase_date ? 'Bought ' + s.purchase_date : '',
      ].filter(Boolean).join(' · ');
      const costPerKm = (s.price && total > 0)
        ? (parseFloat(s.price) / total).toFixed(2) + ' /km'
        : '';

      return `<div class="shoe-card${s.retired ? ' retired' : ''}">
        <div class="shoe-card-hd">
          <div class="shoe-card-name">${escHtml(s.name)}</div>
          ${alertBadge}
        </div>
        ${meta ? `<div class="shoe-card-meta">${escHtml(meta)}</div>` : ''}
        <div class="shoe-wear-row">
          <span class="shoe-wear-label">${total.toFixed(0)} km</span>
          <div class="shoe-wear-bar-wrap">
            <div class="shoe-wear-bar" style="width:${pct}%;background:${color}"></div>
          </div>
          <span class="shoe-wear-pct">${pct}%</span>
        </div>
        <div style="font-family:var(--font-mono);font-size:12px;color:var(--text-3);margin-bottom:8px">
          of ${maxKm} km max${costPerKm ? ' · ' + costPerKm : ''}
        </div>
        <div class="shoe-card-actions">
          <button class="shoe-card-act" data-shoe-action="filter" data-shoe-id="${escHtml(s.id)}">VIEW RUNS</button>
          <button class="shoe-card-act" data-shoe-action="edit"   data-shoe-id="${escHtml(s.id)}">Modifier</button>
          ${s.retired
            ? `<button class="shoe-card-act unretire" data-shoe-action="unretire" data-shoe-id="${escHtml(s.id)}">UN-RETIRE</button>`
            : `<button class="shoe-card-act retire"   data-shoe-action="retire"   data-shoe-id="${escHtml(s.id)}">Retirer</button>`
          }
          <button class="shoe-card-act danger" data-shoe-action="delete" data-shoe-id="${escHtml(s.id)}">Supprimer</button>
        </div>
      </div>`;
    };

    const activeEl  = document.getElementById('shoeActiveList');
    const retiredEl = document.getElementById('shoeRetiredList');
    const retiredSec = document.getElementById('shoeRetiredSection');

    activeEl.innerHTML = active.length
      ? active.map(shoeCardHtml).join('')
      : '<div class="run-empty">Aucune paire. Ajoute la première.</div>';

    if (retired.length) {
      retiredEl.innerHTML = retired.map(shoeCardHtml).join('');
      retiredSec.hidden = false;
    } else {
      retiredSec.hidden = true;
    }
  }

  function openShoeModal(id) {
    document.getElementById('shoeEditId').value = id || '';
    if (id) {
      const s = _runShoes.find(x => x.id === id);
      if (!s) return;
      document.getElementById('shoeModalTitle').textContent = 'Modifier la paire';
      document.getElementById('shoeNameInput').value     = s.name || '';
      document.getElementById('shoeBrandInput').value    = s.brand || '';
      document.getElementById('shoeModelInput').value    = s.model || '';
      document.getElementById('shoePurchaseDate').value  = s.purchase_date || '';
      document.getElementById('shoePriceInput').value    = s.price || '';
      document.getElementById('shoeMaxKmInput').value    = s.max_km || 800;
    } else {
      document.getElementById('shoeModalTitle').textContent = 'Ajouter une paire';
      document.getElementById('shoeNameInput').value     = '';
      document.getElementById('shoeBrandInput').value    = '';
      document.getElementById('shoeModelInput').value    = '';
      document.getElementById('shoePurchaseDate').value  = '';
      document.getElementById('shoePriceInput').value    = '';
      document.getElementById('shoeMaxKmInput').value    = 800;
    }
    document.getElementById('shoeModalBg').hidden = false;
  }

  function closeShoeModal() {
    document.getElementById('shoeModalBg').hidden = true;
  }

  async function saveShoe() {
    const mod  = await getRunMod();
    const name = document.getElementById('shoeNameInput').value.trim();
    if (!name) { showRunToast('Shoe name required.'); return; }

    const fields = {
      name,
      brand:         document.getElementById('shoeBrandInput').value.trim()  || null,
      model:         document.getElementById('shoeModelInput').value.trim()  || null,
      purchase_date: document.getElementById('shoePurchaseDate').value        || null,
      price:         parseFloat(document.getElementById('shoePriceInput').value) || null,
      max_km:        parseFloat(document.getElementById('shoeMaxKmInput').value) || 800,
    };

    const editId = document.getElementById('shoeEditId').value;
    try {
      if (editId) await mod.updateShoe(editId, fields);
      else        await mod.addShoe(fields);
    } catch (e) { showRunToast('Erreur : ' + e.message); return; }

    closeShoeModal();
    _runShoes = await mod.loadShoes();
    populateRunSelects();
    renderShoeList();
    showRunToast(editId ? 'Paire modifiée' : 'Paire ajoutée');
  }

  // ── ROUTES TAB ───────────────────────────────────────────────

  async function initRoutesTab() {
    if (_routeInitDone) { await refreshRoutes(); return; }
    _routeInitDone = true;

    document.getElementById('routeAddBtn').addEventListener('click', () => openRouteModal(null));
    document.getElementById('routeModalClose').addEventListener('click', closeRouteModal);
    document.getElementById('routeModalBg').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeRouteModal();
    });
    document.getElementById('routeModalSave').addEventListener('click', saveRoute);
    document.getElementById('routeDetailBack').addEventListener('click', hideRouteDetail);

    document.getElementById('routeList').addEventListener('click', e => routeCardClick(e));
    document.getElementById('routeDetailContent').addEventListener('click', e => routeDetailClick(e));

    await refreshRoutes();
  }

  async function refreshRoutes() {
    const mod = await getRunMod();
    try { _runRoutes = await mod.loadRoutes(); } catch (e) { console.error(e); return; }
    populateRunSelects();
    renderRouteList();
  }

  function renderRouteList() {
    const el = document.getElementById('routeList');
    if (!_runRoutes.length) {
      el.innerHTML = '<div class="run-empty">Aucun parcours enregistré.</div>';
      return;
    }
    el.innerHTML = _runRoutes.map(r => routeCardHtml(r)).join('');
  }

  function routeCardHtml(r) {
    const dist = r.distance_km ? parseFloat(r.distance_km).toFixed(2) + ' km' : '—';
    const elev = r.elevation_m ? '+' + r.elevation_m + ' m' : '';
    const meta = [dist, elev].filter(Boolean).join(' · ');
    const timesLabel = r.times_run === 1 ? '1 run' : (r.times_run || 0) + ' runs';

    return `<div class="route-card">
      <div class="route-card-hd">
        <div class="route-card-name">${escHtml(r.name)}</div>
        <span class="route-card-times">${escHtml(timesLabel)}</span>
      </div>
      ${meta ? `<div class="route-card-meta">${escHtml(meta)}</div>` : ''}
      ${r.notes ? `<div style="font-size:12px;color:var(--text-3);margin-bottom:8px">${escHtml(r.notes)}</div>` : ''}
      <div class="route-card-actions">
        <button class="route-card-act primary" data-route-action="run"    data-route-id="${escHtml(r.id)}">▶ Courir ce parcours</button>
        <button class="route-card-act"         data-route-action="detail" data-route-id="${escHtml(r.id)}">STATS</button>
        <button class="route-card-act"         data-route-action="edit"   data-route-id="${escHtml(r.id)}">Modifier</button>
        <button class="route-card-act danger"  data-route-action="delete" data-route-id="${escHtml(r.id)}">Supprimer</button>
      </div>
    </div>`;
  }

  async function routeCardClick(e) {
    const btn = e.target.closest('[data-route-action]');
    if (!btn) return;
    const id = btn.dataset.routeId;
    const action = btn.dataset.routeAction;
    const mod = await getRunMod();

    if (action === 'run') {
      const r = _runRoutes.find(x => x.id === id);
      if (!r) return;
      // Pre-fill LOG RUN with route distance + elevation and switch there
      if (r.distance_km) document.getElementById('runDistance').value = parseFloat(r.distance_km).toFixed(2);
      if (r.elevation_m) document.getElementById('runElevation').value = r.elevation_m;
      document.getElementById('runRoute').value = id;
      // Make sure more-details is open so elevation is visible
      if (r.elevation_m) {
        document.getElementById('runMoreDetails').hidden = false;
        document.getElementById('runMoreToggle').textContent = '▾ MORE DETAILS';
      }
      updatePaceDisplay();
      switchRunTab('log');
      showRunToast('Route pre-filled — add your time and save!');
      return;
    }

    if (action === 'detail') { await showRouteDetail(id); return; }

    if (action === 'edit') { openRouteModal(id); return; }

    if (action === 'delete') {
      if (!confirm('Supprimer ce parcours ? L’historique des courses est conservé.')) return;
      try { await mod.deleteRoute(id); } catch (err) { showRunToast('Erreur : ' + err.message); return; }
      _runRoutes = await mod.loadRoutes();
      populateRunSelects();
      renderRouteList();
      showRunToast('Route deleted.');
    }
  }

  async function showRouteDetail(id) {
    const mod = await getRunMod();
    const r = _runRoutes.find(x => x.id === id);
    if (!r) return;

    // Load all runs on this route
    let sessions = [];
    try { sessions = await mod.loadSessions({ route_id: id, limit: 100 }); }
    catch (_) {}

    const dist = r.distance_km ? parseFloat(r.distance_km).toFixed(2) + ' km' : '—';
    const elev = r.elevation_m ? '+' + r.elevation_m + ' m' : '—';
    const timesLabel = r.times_run === 1 ? '1 run' : (r.times_run || 0) + ' runs';

    // Best and average pace
    const paces = sessions.map(s => s.pace_sec_per_km).filter(Boolean);
    const bestPace = paces.length ? mod.formatPace(Math.min(...paces)) : '—';
    const avgPace  = paces.length ? mod.formatPace(Math.round(paces.reduce((a,b)=>a+b,0)/paces.length)) : '—';

    // Best time (duration for sessions near the route distance)
    const durations = sessions.map(s => s.duration_sec).filter(Boolean);
    const bestTime = durations.length ? mod.formatDuration(Math.min(...durations)) : '—';

    const lastRun = sessions.length ? sessions[0].started_at : '—';

    // Recent runs on this route (up to 5)
    const recentHtml = sessions.slice(0, 5).map(s => {
      const d = s.distance_km == null ? '—' : parseFloat(s.distance_km).toFixed(2) + ' km';
      const p = mod.formatPace(s.pace_sec_per_km);
      const t = mod.formatDuration(s.duration_sec);
      return `<div class="rh-det-row">
        <span class="rh-det-row-k">${escHtml(s.started_at)}</span>
        <span class="rh-det-row-v">${escHtml(d)} · ${escHtml(t)} · ${escHtml(p)}</span>
      </div>`;
    }).join('');

    document.getElementById('routeDetailContent').innerHTML = `
      <div class="route-det-hero">
        <div class="route-det-name">${escHtml(r.name)}</div>
        ${r.notes ? `<div style="font-size:12px;color:var(--text-3);margin-bottom:6px">${escHtml(r.notes)}</div>` : ''}
        <div class="route-det-grid">
          <div class="route-det-stat"><div class="route-det-stat-val">${escHtml(dist)}</div><div class="route-det-stat-lbl">Distance</div></div>
          <div class="route-det-stat"><div class="route-det-stat-val">${escHtml(elev)}</div><div class="route-det-stat-lbl">Dénivelé</div></div>
          <div class="route-det-stat"><div class="route-det-stat-val">${escHtml(timesLabel)}</div><div class="route-det-stat-lbl">Runs</div></div>
        </div>
      </div>

      <div class="rh-det-section">
        <div class="rh-det-section-title">PERFORMANCE</div>
        <div class="rh-det-row"><span class="rh-det-row-k">BEST PACE</span><span class="rh-det-row-v">${escHtml(bestPace)}</span></div>
        <div class="rh-det-row"><span class="rh-det-row-k">AVG PACE</span><span class="rh-det-row-v">${escHtml(avgPace)}</span></div>
        <div class="rh-det-row"><span class="rh-det-row-k">Meilleur temps</span><span class="rh-det-row-v">${escHtml(bestTime)}</span></div>
        <div class="rh-det-row"><span class="rh-det-row-k">LAST RUN</span><span class="rh-det-row-v">${escHtml(lastRun)}</span></div>
      </div>

      ${recentHtml ? `<div class="rh-det-section">
        <div class="rh-det-section-title">Dernières courses sur ce parcours</div>
        ${recentHtml}
      </div>` : ''}

      <div class="rh-det-actions">
        <button class="rh-det-btn" data-route-action="run"    data-route-id="${escHtml(r.id)}">▶ Courir ce parcours</button>
        <button class="rh-det-btn" data-route-action="filter" data-route-id="${escHtml(r.id)}">Voir toutes les courses</button>
      </div>`;

    document.getElementById('routeList').style.display = 'none';
    document.getElementById('routeDetail').classList.remove('hidden');
  }

  function routeDetailClick(e) {
    const btn = e.target.closest('[data-route-action]');
    if (!btn) return;
    const id = btn.dataset.routeId;
    const action = btn.dataset.routeAction;
    if (action === 'run') {
      hideRouteDetail();
      routeCardClick({ target: btn }); // reuse card click handler
    }
    if (action === 'filter') {
      document.getElementById('rhFilterRoute').value = id;
      switchRunTab('history');
    }
  }

  function hideRouteDetail() {
    document.getElementById('routeDetail').classList.add('hidden');
    document.getElementById('routeList').style.display = '';
  }

  function openRouteModal(id) {
    document.getElementById('routeEditId').value = id || '';
    if (id) {
      const r = _runRoutes.find(x => x.id === id);
      if (!r) return;
      document.getElementById('routeModalTitle').textContent = 'Modifier le parcours';
      document.getElementById('routeNameInput').value = r.name || '';
      document.getElementById('routeDistInput').value = r.distance_km || '';
      document.getElementById('routeElevInput').value = r.elevation_m || '';
      document.getElementById('routeNotesInput').value = r.notes || '';
    } else {
      document.getElementById('routeModalTitle').textContent = 'Ajouter un parcours';
      document.getElementById('routeNameInput').value  = '';
      document.getElementById('routeDistInput').value  = '';
      document.getElementById('routeElevInput').value  = '';
      document.getElementById('routeNotesInput').value = '';
    }
    document.getElementById('routeModalBg').hidden = false;
  }

  function closeRouteModal() {
    document.getElementById('routeModalBg').hidden = true;
  }

  async function saveRoute() {
    const mod  = await getRunMod();
    const name = document.getElementById('routeNameInput').value.trim();
    if (!name) { showRunToast('Route name required.'); return; }

    const fields = {
      name,
      distance_km: parseFloat(document.getElementById('routeDistInput').value) || null,
      elevation_m: parseFloat(document.getElementById('routeElevInput').value) || null,
      notes:       document.getElementById('routeNotesInput').value.trim() || null,
    };

    const editId = document.getElementById('routeEditId').value;
    try {
      if (editId) await mod.updateRoute(editId, fields);
      else        await mod.addRoute(fields);
    } catch (e) { showRunToast('Erreur : ' + e.message); return; }

    closeRouteModal();
    _runRoutes = await mod.loadRoutes();
    populateRunSelects();
    renderRouteList();
    showRunToast(editId ? 'Parcours modifié' : 'Parcours ajouté');
  }


  // ════════════════════════════════════════════════════════════
  // CARDIO — NATATION + INTERVALLES RUNNING (12/2026)
  // ════════════════════════════════════════════════════════════
  async function getCdoMod() {
    if (!_cdoMod) _cdoMod = await import('../cardio-data.js');
    return _cdoMod;
  }
  async function getTZ() { return import('../tz.js'); }
  function cdoNum(v) { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; }
  function cdoKm(n) { return (Math.round(n * 100) / 100).toString().replace('.', ','); }
  function cdoColors() {
    const cs = getComputedStyle(document.documentElement);
    return {
      color: (cs.getPropertyValue('--accent-gold').trim() || '#6B93FF'),
      grid: (cs.getPropertyValue('--border').trim() || 'rgba(255,255,255,0.08)'),
      text: (cs.getPropertyValue('--text-3').trim() || '#8a8780'),
    };
  }
  function cdoSegActive(segEl, attr, val) {
    segEl.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset[attr] === val));
  }
  async function cdoLoadWeight() {
    const mod = await getCdoMod();
    if (_cdoWeightKg == null) _cdoWeightKg = await mod.getCurrentWeightKg();
    return _cdoWeightKg;
  }

  // ── NATATION ──
  async function initSwimTab() {
    const mod = await getCdoMod();
    const TZ = await getTZ();
    if (!_swimInit) {
      _swimInit = true;
      document.getElementById('swimDate').value = TZ.todayStr();
      document.getElementById('swimDate').max = TZ.todayStr();
      _swimBlocks = mod.SWIM_TEMPLATE.sets.map(s => ({ ...s }));
      document.getElementById('swimTemplateBtn').addEventListener('click', () => {
        _swimBlocks = mod.SWIM_TEMPLATE.sets.map(s => ({ ...s }));
        document.getElementById('swimPool').value = mod.DEFAULT_POOL_M;
        renderSwimBlocks(); updateSwimSummary();
        window.haptic && window.haptic('light');
      });
      document.getElementById('swimAddBlock').addEventListener('click', () => {
        const last = _swimBlocks[_swimBlocks.length - 1];
        _swimBlocks.push(last ? { ...last } : { series: 4, lengths: 2, stroke: 'crawl', rest_sec: 30 });
        renderSwimBlocks(); updateSwimSummary();
      });
      document.getElementById('swimPool').addEventListener('input', updateSwimSummary);
      document.getElementById('swimDuration').addEventListener('input', updateSwimSummary);
      document.getElementById('swimSaveBtn').addEventListener('click', saveSwim);
      document.getElementById('swimProgSeg').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
        _swimMetric = b.dataset.m; cdoSegActive(document.getElementById('swimProgSeg'), 'm', _swimMetric); renderSwimProgress();
      }));
      document.getElementById('swimHistList').addEventListener('click', async e => {
        const btn = e.target.closest('[data-swim-del]');
        if (!btn) return;
        if (!confirm('Supprimer cette séance de natation ?')) return;
        try { await mod.deleteSwimSession(btn.dataset.swimDel); await loadSwimHistory(); }
        catch (err) { showRunToast('Erreur : ' + err.message, false); }
      });
      renderSwimBlocks();
    }
    const w = await cdoLoadWeight();
    document.getElementById('swimWeight').textContent = w ? (Math.round(w * 10) / 10).toString().replace('.', ',') + ' kg' : '—';
    updateSwimSummary();
    await loadSwimHistory();
  }

  function renderSwimBlocks() {
    const mod = _cdoMod;
    const wrap = document.getElementById('swimBlocks');
    wrap.innerHTML = _swimBlocks.map((b, i) => `
      <div class="cdo-block" data-i="${i}">
        <div class="cdo-block-head">
          <span class="cdo-block-title">Bloc ${i + 1}</span>
          ${_swimBlocks.length > 1 ? `<button class="cdo-block-del" data-del="${i}" aria-label="Supprimer le bloc">×</button>` : ''}
        </div>
        <div class="cdo-grid4">
          <div class="run-field"><span class="run-label">Séries</span><input class="run-input" type="number" inputmode="numeric" min="1" data-f="series" value="${b.series}"></div>
          <div class="run-field"><span class="run-label">Longueurs</span><input class="run-input" type="number" inputmode="numeric" min="1" data-f="lengths" value="${b.lengths}"></div>
          <div class="run-field"><span class="run-label">Nage</span>
            <select class="run-select" data-f="stroke">${mod.STROKES.map(s => `<option value="${s.key}"${s.key === b.stroke ? ' selected' : ''}>${s.label}</option>`).join('')}</select>
          </div>
          <div class="run-field"><span class="run-label">Pause (s)</span><input class="run-input" type="number" inputmode="numeric" min="0" step="5" data-f="rest_sec" value="${b.rest_sec}"></div>
        </div>
        <div class="cdo-sub" data-sub="${i}"></div>
      </div>`).join('');
    wrap.querySelectorAll('.cdo-block').forEach(el => {
      const i = +el.dataset.i;
      el.querySelectorAll('[data-f]').forEach(inp => {
        const ev = inp.tagName === 'SELECT' ? 'change' : 'input';
        inp.addEventListener(ev, () => {
          _swimBlocks[i][inp.dataset.f] = inp.tagName === 'SELECT' ? inp.value : cdoNum(inp.value);
          updateSwimSummary();
        });
      });
      const del = el.querySelector('[data-del]');
      if (del) del.addEventListener('click', () => { _swimBlocks.splice(i, 1); renderSwimBlocks(); updateSwimSummary(); });
    });
  }

  function currentSwimCalc() {
    const mod = _cdoMod;
    const durStr = document.getElementById('swimDuration').value;
    return mod.computeSwim({
      poolM: cdoNum(document.getElementById('swimPool').value) || mod.DEFAULT_POOL_M,
      sets: _swimBlocks,
      durationSec: durStr.trim() ? mod.parseDuration(durStr) : null,
      weightKg: _cdoWeightKg,
    });
  }

  function updateSwimSummary() {
    const mod = _cdoMod;
    if (!mod) return;
    const pool = cdoNum(document.getElementById('swimPool').value) || mod.DEFAULT_POOL_M;
    _swimBlocks.forEach((b, i) => {
      const sub = document.querySelector(`[data-sub="${i}"]`);
      if (sub) sub.textContent = `${b.series || 0} × ${b.lengths || 0} × ${pool} m = ${(b.series || 0) * (b.lengths || 0) * pool} m`;
    });
    const c = currentSwimCalc();
    document.getElementById('swimSumDist').textContent = c.distance_m.toLocaleString('fr-CA') + ' m';
    document.getElementById('swimSumPace').textContent = c.pace_sec_per_100m ? mod.formatDuration(c.pace_sec_per_100m) : '—';
    document.getElementById('swimSumKcal').textContent = c.calories != null ? c.calories : '—';
    const notes = [];
    if (c.duration_estimated && c.distance_m) notes.push(`Temps estimé ${mod.formatDuration(c.total_sec)} (2:30 /100 m) — saisis ton temps réel`);
    if (c.rest_sec) notes.push(`pauses ${mod.formatDuration(c.rest_sec)}`);
    if (!_cdoWeightKg) notes.push('poids inconnu : renseigne-le dans Nutrition');
    if (c.distance_m >= mod.SWIM_HABIT_MIN_M) notes.push('✓ coche RUN / CARDIO');
    document.getElementById('swimSumNote').textContent = notes.join(' · ');
  }

  async function saveSwim() {
    if (_swimSaving) return;
    const mod = await getCdoMod();
    const c = currentSwimCalc();
    if (!c.distance_m) { showRunToast('Ajoute au moins une série.', false); return; }
    const durStr = document.getElementById('swimDuration').value.trim();
    const date = document.getElementById('swimDate').value;
    _swimSaving = true;
    const btn = document.getElementById('swimSaveBtn');
    btn.disabled = true; btn.textContent = 'ENREGISTREMENT…';
    try {
      await mod.addSwimSession({
        date,
        pool_length_m: cdoNum(document.getElementById('swimPool').value) || mod.DEFAULT_POOL_M,
        sets: c.sets,
        total_distance_m: c.distance_m,
        duration_sec: durStr ? c.total_sec : null,
        pace_sec_per_100m: durStr ? c.pace_sec_per_100m : null,
        calories_burned: c.calories,
        notes: document.getElementById('swimNotes').value.trim() || null,
      });
      const checked = await mod.autoCheckCardioHabit({ kind: 'swim', dateStr: date, distanceM: c.distance_m });
      document.getElementById('swimNotes').value = '';
      document.getElementById('swimDuration').value = '';
      updateSwimSummary();
      await loadSwimHistory();
      window.haptic && window.haptic('success');
      showRunToast(`Séance enregistrée · ${c.distance_m} m` + (checked ? ' · ✓ RUN / CARDIO coché' : ''), checked);
    } catch (e) {
      console.error('saveSwim', e);
      if (/swim_sessions/.test(e.message || '') || e.code === 'PGRST205' || e.code === '42P01') document.getElementById('swimMigrationWarn').hidden = false;
      showRunToast('Erreur : ' + e.message, false);
    } finally {
      _swimSaving = false; btn.disabled = false; btn.textContent = 'ENREGISTRER LA SÉANCE';
    }
  }

  async function loadSwimHistory() {
    const mod = await getCdoMod();
    const TZ = await getTZ();
    const list = document.getElementById('swimHistList');
    try {
      _swimSessions = await mod.loadSwimSessions(60);
      document.getElementById('swimMigrationWarn').hidden = true;
    } catch (e) {
      console.warn('loadSwimSessions', e);
      _swimSessions = [];
      if (e.code === 'PGRST205' || e.code === '42P01' || /swim_sessions/.test(e.message || '')) document.getElementById('swimMigrationWarn').hidden = false;
    }
    if (!_swimSessions.length) {
      list.innerHTML = '<div class="run-empty">Aucune séance de natation.</div>';
    } else {
      const strokeLbl = Object.fromEntries(mod.STROKES.map(s => [s.key, s.label]));
      list.innerHTML = _swimSessions.slice(0, 15).map(s => {
        const sets = Array.isArray(s.sets) ? s.sets : [];
        const desc = sets.map(b => `${b.series}×${b.lengths} ${strokeLbl[b.stroke] || ''}${b.rest_sec ? ' (' + b.rest_sec + ' s)' : ''}`).join(' + ');
        const meta = [s.duration_sec ? mod.formatDuration(s.duration_sec) : null,
                      s.pace_sec_per_100m ? mod.formatPacePer100(s.pace_sec_per_100m) : null,
                      s.calories_burned ? s.calories_burned + ' kcal' : null].filter(Boolean).join(' · ');
        return `<div class="cdo-hist-row">
          <div class="cdo-hist-date">${escHtml(TZ.fmtFr(s.date, { weekday:'short', day:'numeric', month:'short' }))} · bassin ${s.pool_length_m} m</div>
          <div class="cdo-hist-main">${(s.total_distance_m || 0).toLocaleString('fr-CA')} m${s.total_distance_m >= mod.SWIM_HABIT_MIN_M ? '<span class="cdo-badge">CARDIO ✓</span>' : ''}</div>
          <div class="cdo-hist-meta">${escHtml(desc)}${meta ? '<br>' + escHtml(meta) : ''}</div>
          <button class="cdo-hist-del" data-swim-del="${escHtml(s.id)}" aria-label="Supprimer">×</button>
        </div>`;
      }).join('');
    }
    renderSwimProgress();
  }

  function renderSwimProgress() {
    const mod = _cdoMod;
    const box = document.getElementById('swimProgChart');
    const sess = _swimSessions.slice(0, 20).reverse();
    let pts, fmt, invert = false;
    if (_swimMetric === 'distance') { pts = sess.map(s => ({ date: s.date, value: s.total_distance_m || 0 })); fmt = v => Math.round(v) + ' m'; }
    else if (_swimMetric === 'time') { pts = sess.filter(s => s.duration_sec).map(s => ({ date: s.date, value: s.duration_sec })); fmt = v => mod.formatDuration(v); }
    else { pts = sess.filter(s => s.pace_sec_per_100m).map(s => ({ date: s.date, value: s.pace_sec_per_100m })); fmt = v => mod.formatDuration(v); invert = true; }
    box.innerHTML = pts.length
      ? mod.progressChartSvg(pts, { ...cdoColors(), fmt, invert }) + (invert ? '<div class="cdo-sub" style="text-align:center">Plus haut = plus rapide</div>' : '')
      : '<div class="cdo-chart-empty">Pas encore de données pour ce graphique.</div>';
  }

  // ── RUNNING : type de séance, intervalles, calories, progression ──
  async function initRunCardioExtras() {
    const mod = await getCdoMod();
    if (!_runCardioInit) {
      _runCardioInit = true;
      document.getElementById('runKindSeg').querySelectorAll('button').forEach(b => b.addEventListener('click', () => setRunKind(b.dataset.k)));
      document.getElementById('runAddInterval').addEventListener('click', () => {
        const last = _runIntervals[_runIntervals.length - 1];
        _runIntervals.push(last ? { ...last } : { label: 'Segment', reps: 1, work_sec: 300, speed_kmh: 10, incline_pct: 1, rest_sec: 0, rest_speed_kmh: 0 });
        renderRunIntervals(); applyIntervalsToForm();
      });
      document.getElementById('runDistance').addEventListener('input', updateRunKcalEstimate);
      document.getElementById('runProgSeg').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
        _runProgMetric = b.dataset.m; cdoSegActive(document.getElementById('runProgSeg'), 'm', _runProgMetric); renderRunProgress();
      }));
    }
    await cdoLoadWeight();
    updateRunKcalEstimate();
    renderRunProgress();
  }

  function setRunKind(kind) {
    const mod = _cdoMod;
    _runKind = kind;
    cdoSegActive(document.getElementById('runKindSeg'), 'k', kind);
    const preset = mod.RUN_PRESETS[kind] || mod.RUN_PRESETS.free;
    _runIntervals = preset.intervals.map(s => ({ ...s }));
    document.getElementById('runIntervalsWrap').hidden = kind === 'free';
    if (preset.run_type) {
      const sel = document.getElementById('runType');
      if ([...sel.options].some(o => o.value === preset.run_type)) sel.value = preset.run_type;
    }
    document.getElementById('runDistance').dataset.manual = '';
    document.getElementById('runDuration').dataset.manual = '';
    renderRunIntervals();
    applyIntervalsToForm(true);
  }

  function secToMmss(sec) { sec = Math.round(sec || 0); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  function mmssToSec(str) { const s = String(str || '').trim(); if (!s) return 0; if (s.includes(':')) { const [m, x] = s.split(':'); return (parseInt(m, 10) || 0) * 60 + (parseInt(x, 10) || 0); } return Math.round(cdoNum(s) * 60); }

  function renderRunIntervals() {
    const wrap = document.getElementById('runIntervals');
    wrap.innerHTML = _runIntervals.map((s, i) => `
      <div class="cdo-block" data-i="${i}">
        <div class="cdo-block-head">
          <input class="run-input" data-f="label" value="${escHtml(s.label || '')}" style="font-size:16px;padding:6px 8px;flex:1;text-align:left" aria-label="Nom du segment">
          <button class="cdo-block-del" data-del="${i}" aria-label="Supprimer">×</button>
        </div>
        <div class="cdo-grid4">
          <div class="run-field"><span class="run-label">RÉPÉT.</span><input class="run-input" type="number" inputmode="numeric" min="1" data-f="reps" value="${s.reps}"></div>
          <div class="run-field"><span class="run-label">DURÉE</span><input class="run-input" type="text" inputmode="numeric" data-f="work_sec" data-t="mmss" value="${secToMmss(s.work_sec)}"></div>
          <div class="run-field"><span class="run-label">KM/H</span><input class="run-input" type="number" inputmode="decimal" step="0.1" min="0" data-f="speed_kmh" value="${s.speed_kmh}"></div>
          <div class="run-field"><span class="run-label">PENTE %</span><input class="run-input" type="number" inputmode="decimal" step="0.5" min="0" max="30" data-f="incline_pct" value="${s.incline_pct}"></div>
        </div>
        <div class="cdo-grid3" style="margin-top:8px">
          <div class="run-field"><span class="run-label">RÉCUP.</span><input class="run-input" type="text" inputmode="numeric" data-f="rest_sec" data-t="mmss" value="${secToMmss(s.rest_sec)}"></div>
          <div class="run-field"><span class="run-label">KM/H RÉCUP.</span><input class="run-input" type="number" inputmode="decimal" step="0.1" min="0" data-f="rest_speed_kmh" value="${s.rest_speed_kmh}"></div>
          <div class="run-field"><span class="run-label">&nbsp;</span><div class="cdo-sub" style="margin:0;padding-top:10px" data-isub="${i}"></div></div>
        </div>
      </div>`).join('');
    wrap.querySelectorAll('.cdo-block').forEach(el => {
      const i = +el.dataset.i;
      el.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('input', () => {
        const f = inp.dataset.f;
        _runIntervals[i][f] = f === 'label' ? inp.value : inp.dataset.t === 'mmss' ? mmssToSec(inp.value) : cdoNum(inp.value);
        applyIntervalsToForm();
      }));
      el.querySelector('[data-del]').addEventListener('click', () => { _runIntervals.splice(i, 1); renderRunIntervals(); applyIntervalsToForm(); });
    });
    updateIntervalSubs();
  }

  function updateIntervalSubs() {
    _runIntervals.forEach((s, i) => {
      const el = document.querySelector(`[data-isub="${i}"]`);
      if (el) el.textContent = `${s.reps}× ${secToMmss(s.work_sec)}` + (s.rest_sec ? ` / ${secToMmss(s.rest_sec)}` : '');
    });
  }

  // Remplit distance + durée depuis les intervalles (modifiable ensuite à la main)
  function applyIntervalsToForm(force) {
    const mod = _cdoMod;
    updateIntervalSubs();
    const tot = mod.intervalsTotals(_runIntervals);
    document.getElementById('runIntervalsTotals').textContent = _runIntervals.length
      ? `Total : ${mod.formatDuration(tot.duration_sec)} · ${cdoKm(tot.distance_km)} km (calculé depuis vitesses et durées)`
      : '';
    if (_runKind !== 'free' && _runIntervals.length) {
      const dEl = document.getElementById('runDistance'), tEl = document.getElementById('runDuration');
      if (force || !dEl.dataset.manual) dEl.value = tot.distance_km || '';
      if (force || !tEl.dataset.manual) {
        const h = Math.floor(tot.duration_sec / 3600), m = Math.floor((tot.duration_sec % 3600) / 60), s = tot.duration_sec % 60;
        tEl.value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      }
      updatePaceDisplay();
    }
    updateRunKcalEstimate();
  }

  function runKcalEstimate() {
    const mod = _cdoMod;
    if (!mod) return null;
    const dist = cdoNum(document.getElementById('runDistance').value);
    return mod.estimateRunKcal({ weightKg: _cdoWeightKg, distanceKm: dist, intervals: _runKind === 'free' ? [] : _runIntervals });
  }

  function updateRunKcalEstimate() {
    const el = document.getElementById('runKcalEst');
    if (!el || !_cdoMod) return;
    const kcal = runKcalEstimate();
    const dist = cdoNum(document.getElementById('runDistance').value);
    const parts = [];
    if (kcal != null) parts.push(`≈ <b>${kcal} kcal</b> (poids ${cdoKm(_cdoWeightKg)} kg)`);
    else if (!_cdoWeightKg) parts.push('Calories : poids inconnu (à saisir dans Nutrition)');
    if (dist >= _cdoMod.RUN_HABIT_MIN_KM) parts.push('✓ coche RUN / CARDIO');
    el.innerHTML = parts.join(' · ');
  }

  async function renderRunProgress() {
    const box = document.getElementById('runProgChart');
    if (!box) return;
    const mod = await getCdoMod();
    const runMod = await getRunMod();
    let sess = [];
    try { sess = (await runMod.loadRecentSessions(20)).slice().reverse(); } catch (e) { console.warn(e); }
    let pts, fmt, invert = false;
    if (_runProgMetric === 'distance') { pts = sess.map(s => ({ date: s.started_at, value: Number(s.distance_km) || 0 })); fmt = v => cdoKm(v) + ' km'; }
    else if (_runProgMetric === 'time') { pts = sess.filter(s => s.duration_sec).map(s => ({ date: s.started_at, value: s.duration_sec })); fmt = v => mod.formatDuration(v); }
    else { pts = sess.filter(s => s.pace_sec_per_km).map(s => ({ date: s.started_at, value: s.pace_sec_per_km })); fmt = v => mod.formatDuration(v); invert = true; }
    box.innerHTML = pts.length
      ? mod.progressChartSvg(pts, { ...cdoColors(), fmt, invert }) + (invert ? '<div class="cdo-sub" style="text-align:center">Allure /km — plus haut = plus rapide</div>' : '')
      : '<div class="cdo-chart-empty">Pas encore de course enregistrée.</div>';
  }

  /** Champs supplémentaires envoyés avec une course (intervalles + type de séance). */
  function runCardioFields() {
    return {
      intervals: _runKind === 'free' ? [] : _runIntervals.map(s => ({ ...s })),
      workout_kind: _runKind,
    };
  }

  async function runAfterSaved(session) {
    const mod = await getCdoMod();
    const km = Number(session.distance_km) || 0;
    const label = _runKind === 'incline_walk' ? `Marche inclinée ${cdoKm(km)} km`
      : _runKind === 'norwegian_4x4' ? `Norwegian 4x4 · ${cdoKm(km)} km`
      : `Course ${cdoKm(km)} km`;
    const checked = await mod.autoCheckCardioHabit({ kind: 'run', dateStr: session.started_at, distanceKm: km, label });
    // remise à zéro du type de séance
    document.getElementById('runDistance').dataset.manual = '';
    document.getElementById('runDuration').dataset.manual = '';
    setRunKind('free');
    renderRunProgress();
    return checked;
  }

  // En dernier : l'onglet mémorisé peut utiliser n'importe quel état déclaré plus haut.
  (function initGymTabs() {
    document.querySelectorAll('.gym-tab').forEach(btn => {
      btn.addEventListener('click', () => { window.haptic && window.haptic('light'); switchGymTab(btn.dataset.tab, true); });
    });
    document.querySelectorAll('.strength-tab').forEach(btn => {
      btn.addEventListener('click', () => { window.haptic && window.haptic('light'); switchStrengthTab(btn.dataset.tab, true); });
    });
    const savedGymTab = localStorage.getItem('gym:active_tab') || 'strength';
    switchGymTab(savedGymTab);
    const savedStrengthTab = localStorage.getItem('gym:strength_tab') || 'freestyle';
    switchStrengthTab(savedStrengthTab);
  })();
