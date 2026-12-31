// finance.html — script de la page (extrait du HTML)
import { requireAuth } from '../auth.js';
import { initUserMenu } from '../user-menu.js';
import * as FinanceData from '../finance-data.js';
import * as CfData from '../cashflow-data.js';
import * as TZ from '../tz.js';
import * as Advisor from '../financial-advisor.js';
await requireAuth();
initUserMenu();

  // ============================================================
  // STORAGE — in-memory CACHE backed by Supabase.
  // UI prefs (tab, currency) stay in localStorage for instant reads.
  // ============================================================
  const UI_PREFS = new Set(['finance_active_tab', 'nw_currency']);
  const CACHE = {};

  function storeGet(key) {
    if (UI_PREFS.has(key)) {
      try { const r = localStorage.getItem(key); return r == null ? null : JSON.parse(r); } catch { return null; }
    }
    return CACHE[key] !== undefined ? CACHE[key] : null;
  }
  function storeSet(key, value) {
    if (UI_PREFS.has(key)) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
      return;
    }
    CACHE[key] = value;
  }

  // ============================================================
  // ORD_FROM_META — must be hoisted to the top of the IIFE.
  // renderOrders runs as part of the FIRST renderAllNetWorth call
  // (long before the ORDERS section is reached) and will TDZ-crash
  // the whole script if any saved orders trigger the render path
  // and ORD_FROM_META hasn't been initialized yet.
  // ============================================================
  const ORD_FROM_META = {
    bank:   { name: 'Bank',   color: '#ffffff' },
    stocks: { name: 'Stocks', color: '#3DD0FF' },
    crypto: { name: 'Crypto', color: '#FF8A6E' },
    other:  { name: 'Other',  color: '#6B93FF' }
  };

  // ============================================================
  // BOTTOM TABS — switch between Net Worth / Subs / Orders.
  // Active tab persisted in localStorage.
  // ============================================================
  const TAB_KEY = 'finance_active_tab';
  const tabs = document.querySelectorAll('.bot-tab');
  const sections = document.querySelectorAll('.section[data-section]');
  function setActiveTab(name) {
    tabs.forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    sections.forEach(s => {
      if (s.dataset.section === name) s.removeAttribute('hidden');
      else s.setAttribute('hidden', '');
    });
    storeSet(TAB_KEY, name);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  tabs.forEach(b => b.addEventListener('click', () => { window.haptic && window.haptic('light'); setActiveTab(b.dataset.tab); }));
  const savedTab = storeGet(TAB_KEY);
  setActiveTab(savedTab && ['net','subs','incoming','wish'].includes(savedTab) ? savedTab : 'net');

  // ============================================================
  // NET WORTH (copied from the main dashboard, verbatim logic)
  // ============================================================
  const CURRENCY_KEY = 'nw_currency';
  const NW_CATS = [
    { key: 'bank',   listId: 'bankList',   totalId: 'bankTotal',   nameId: 'bankName',   amtId: 'bankAmount',   addId: 'bankAddBtn' },
    { key: 'stocks', listId: 'stocksList', totalId: 'stocksTotal', nameId: 'stocksName', amtId: 'stocksAmount', addId: 'stocksAddBtn' },
    { key: 'crypto', listId: 'cryptoList', totalId: 'cryptoTotal', nameId: 'cryptoName', amtId: 'cryptoAmount', addId: 'cryptoAddBtn' },
    { key: 'other',  listId: 'otherList',  totalId: 'otherTotal',  nameId: 'otherName',  amtId: 'otherAmount',  addId: 'otherAddBtn' }
  ];
  const currencyEl = document.getElementById('netWorthCurrency');
  const netWorthTotal = document.getElementById('netWorthTotal');
  const netWorthBreakdown = document.getElementById('netWorthBreakdown');

  let exchangeRates = { CHF: 1, USD: 1, EUR: 1, GBP: 1, CAD: 1, DZD: 1 };
  let ratesOk = false;
  async function loadExchangeRates() {
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/CHF');
      const data = await res.json();
      if (data && data.rates && data.rates.CAD) {
        ratesOk = true;
        exchangeRates = {
          CHF: 1,
          USD: data.rates.USD || 1,
          EUR: data.rates.EUR || 1,
          GBP: data.rates.GBP || 1,
          CAD: data.rates.CAD || 1,
          DZD: data.rates.DZD || 1
        };
        renderAllNetWorth();
        if (typeof renderSubs === 'function') renderSubs();
        refreshCfSavings();
        if (_cfInited) renderCfAll();
      }
    } catch (e) {}
  }

  function fmtMoney(amountCHF) {
    const symbol = currencyEl ? currencyEl.value : 'CHF';
    const rate = exchangeRates[symbol] || 1;
    const num = (Number(amountCHF) || 0) * rate;
    return symbol + ' ' + num.toLocaleString('en-US', { minimumFractionDigits: num % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });
  }

  function renderNetWorthCategory(cat) {
    const items = storeGet('nw:' + cat.key) || [];
    const list = document.getElementById(cat.listId);
    if (!list) return 0;
    list.innerHTML = '';
    let total = 0;
    items.forEach((it, idx) => {
      total += Number(it.amount) || 0;
      const row = document.createElement('div');
      row.className = 'nw-row';
      const name = document.createElement('span');
      name.className = 'nw-name nw-name-edit';
      name.textContent = it.name;
      name.title = 'Touche pour renommer';
      name.addEventListener('click', () => beginNwNameEdit(name, items, idx, cat.key));
      const amt = document.createElement('span');
      amt.className = 'nw-amt nw-amt-edit';
      amt.textContent = fmtMoney(it.amount);
      amt.title = 'Touche pour modifier : +500 ajoute, -200 retire, ou entre le nouveau total';
      amt.addEventListener('click', () => beginNwAmountEdit(amt, items, idx, cat.key));
      const del = document.createElement('button'); del.className = 'nw-del'; del.textContent = '×';
      del.addEventListener('click', () => {
        const removed = items[idx];
        items.splice(idx, 1); storeSet('nw:' + cat.key, items);
        if (removed) {
          logActivity(cat.key, removed.name, -(Number(removed.amount) || 0), 'delete');
          if (removed.id) FinanceData.deleteAsset(removed.id).catch(console.error);
        }
        renderAllNetWorth();
      });
      row.appendChild(name); row.appendChild(amt); row.appendChild(del);
      list.appendChild(row);
    });
    document.getElementById(cat.totalId).textContent = fmtMoney(total);
    return total;
  }

  function beginNwAmountEdit(amtEl, items, idx, catKey) {
    if (amtEl.querySelector('input')) return;
    const symbol = currencyEl ? currencyEl.value : 'CHF';
    const rate = exchangeRates[symbol] || 1;
    const curCHF = Number(items[idx].amount) || 0;
    const curDisplay = curCHF * rate;
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.value = String(curDisplay.toFixed(curDisplay % 1 === 0 ? 0 : 2));
    input.style.cssText = 'width:110px;padding:4px 8px;font-family:var(--font-mono);font-size:12px;background:rgba(0,0,0,0.30);border:1px solid rgba(255,255,255,0.10);color:var(--text-primary);border-radius:6px;text-align:right;font-variant-numeric:tabular-nums;outline:none;';
    amtEl.textContent = '';
    amtEl.appendChild(input);
    setTimeout(() => { input.focus(); input.select(); }, 0);
    let saved = false;
    function save() {
      if (saved) return; saved = true;
      const v = input.value.trim();
      if (v === '') { renderAllNetWorth(); return; }
      // Input is in the DISPLAY currency. Convert back to CHF before storing.
      let nextDisplay = curDisplay;
      if (/^[+\-]\s*\d/.test(v)) {
        const delta = parseFloat(v.replace(/\s+/g, ''));
        if (!isNaN(delta)) nextDisplay = curDisplay + delta;
      } else {
        const n = parseFloat(v);
        if (!isNaN(n)) nextDisplay = n;
      }
      if (nextDisplay < 0) nextDisplay = 0;
      const nextCHF = nextDisplay / rate;
      const deltaCHF = nextCHF - curCHF;
      items[idx].amount = nextCHF;
      storeSet('nw:' + catKey, items);
      if (Math.abs(deltaCHF) > 0.005) {
        logActivity(catKey, items[idx].name, deltaCHF, 'edit');
      }
      if (items[idx].id) FinanceData.updateAsset(items[idx].id, { amount: nextCHF }).catch(console.error);
      renderAllNetWorth();
    }
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); save(); }
      else if (e.key === 'Escape') { saved = true; renderAllNetWorth(); }
    });
    input.addEventListener('blur', save);
  }
  function beginNwNameEdit(nameEl, items, idx, catKey) {
    if (nameEl.querySelector('input')) return;
    const cur = String(items[idx].name || '');
    const input = document.createElement('input');
    input.type = 'text';
    input.value = cur;
    input.style.cssText = 'width:100%;padding:4px 8px;font-family:inherit;font-size:13px;background:rgba(0,0,0,0.30);border:1px solid rgba(255,255,255,0.10);color:var(--text-primary);border-radius:6px;outline:none;';
    nameEl.textContent = '';
    nameEl.appendChild(input);
    setTimeout(() => { input.focus(); input.select(); }, 0);
    let saved = false;
    function save() {
      if (saved) return; saved = true;
      const v = input.value.trim();
      if (v) {
        items[idx].name = v; storeSet('nw:' + catKey, items);
        if (items[idx].id) FinanceData.updateAsset(items[idx].id, { name: v }).catch(console.error);
      }
      renderAllNetWorth();
    }
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); save(); }
      else if (e.key === 'Escape') { saved = true; renderAllNetWorth(); }
    });
    input.addEventListener('blur', save);
  }

  function renderAllNetWorth() {
    let grand = 0;
    const breakdown = [];
    const sliceTotals = {};
    NW_CATS.forEach(cat => {
      const sub = renderNetWorthCategory(cat);
      grand += sub;
      sliceTotals[cat.key] = sub;
      if (sub > 0) breakdown.push(cat.key + ': ' + fmtMoney(sub));
    });
    if (netWorthTotal) netWorthTotal.textContent = fmtMoney(grand);
    if (netWorthBreakdown) netWorthBreakdown.textContent = breakdown.join('  •  ');
    logNetWorthSnapshot(grand);
    renderNetWorthChart();
    renderAllocationDonut(sliceTotals, grand);
    renderActivity();
    if (typeof renderWishlist === 'function') renderWishlist();
    if (typeof renderOrders   === 'function') renderOrders();
    if (typeof updateOrdPreview === 'function') updateOrdPreview();
  }

  // ============================================================
  // ACTIVITY LOG — every add / edit / delete with delta in CHF.
  // Renders newest first. Cap at 50.
  // ============================================================
  const ACTIVITY_KEY = 'nw:activity';
  const ACTIVITY_MAX = 50;
  function logActivity(catKey, name, deltaCHF, kind) {
    const arr = storeGet(ACTIVITY_KEY) || [];
    arr.push({ ts: Date.now(), cat: catKey, name: String(name || ''), delta: Number(deltaCHF) || 0, kind: kind || 'add' });
    if (arr.length > ACTIVITY_MAX) arr.splice(0, arr.length - ACTIVITY_MAX);
    storeSet(ACTIVITY_KEY, arr);
    FinanceData.addActivity('nw:' + catKey, { cat: catKey, name: String(name || ''), delta: Number(deltaCHF) || 0, kind: kind || 'add' }).catch(console.error);
  }
  function fmtActivityDate(ts) {
    const d = new Date(ts);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterday = today - 86400000;
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (dayStart === today) {
      return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }
    if (dayStart === yesterday) return 'yest';
    const mons = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
    return d.getDate() + ' ' + mons[d.getMonth()];
  }
  function renderActivity() {
    const list = document.getElementById('nwActivityList');
    const empty = document.getElementById('nwActivityEmpty');
    const count = document.getElementById('nwActivityCount');
    if (!list) return;
    const arr = (storeGet(ACTIVITY_KEY) || []).slice().sort((a, b) => b.ts - a.ts);
    if (!arr.length) {
      list.classList.add('hidden');
      empty.classList.remove('hidden');
      count.textContent = '—';
      return;
    }
    list.classList.remove('hidden');
    empty.classList.add('hidden');
    count.textContent = arr.length + ' event' + (arr.length === 1 ? '' : 's');
    list.innerHTML = arr.slice(0, 30).map(e => {
      const meta = NW_SLICE_META[e.cat] || { name: e.cat, color: '#FFFFFF' };
      const sign = e.delta >= 0 ? '+' : '—';
      const cls = e.delta >= 0 ? 'up' : 'down';
      const amt = fmtMoney(Math.abs(e.delta));
      const kind = e.kind === 'edit' ? 'modifié' : (e.kind === 'delete' ? 'supprimé' : 'ajouté');
      return '<div class="nw-activity-row" style="color:' + meta.color + '">'
        + '<span class="nw-activity-bar" style="background:' + meta.color + '"></span>'
        + '<div class="nw-activity-info">'
        +   '<div class="nw-activity-name">' + escapeHtml(e.name || '(unnamed)') + '</div>'
        +   '<div class="nw-activity-meta">' + meta.name + ' · ' + kind + '</div>'
        + '</div>'
        + '<span class="nw-activity-amt ' + cls + '">' + sign + amt + '</span>'
        + '<span class="nw-activity-date">' + fmtActivityDate(e.ts) + '</span>'
        + '</div>';
    }).join('');
  }

  // ============================================================
  // ALLOCATION DONUT — pie chart of where money lives + annual subs
  // burn (so you can see how much subs are eating vs your assets).
  // Each NW category gets a fixed color; subs get red because outflow.
  // ============================================================
  const NW_SLICE_META = {
    bank:   { name: 'Bank',     color: '#ffffff' },
    stocks: { name: 'Stocks',   color: '#3DD0FF' },
    crypto: { name: 'Crypto',   color: '#FF8A6E' },
    other:  { name: 'Other',    color: '#6B93FF' },
    subs:   { name: 'Subs/yr',  color: '#FF8A6E' }
  };
  function donutArcPath(cx, cy, rOuter, rInner, startAngle, endAngle) {
    const x1o = cx + rOuter * Math.cos(startAngle);
    const y1o = cy + rOuter * Math.sin(startAngle);
    const x2o = cx + rOuter * Math.cos(endAngle);
    const y2o = cy + rOuter * Math.sin(endAngle);
    const x1i = cx + rInner * Math.cos(endAngle);
    const y1i = cy + rInner * Math.sin(endAngle);
    const x2i = cx + rInner * Math.cos(startAngle);
    const y2i = cy + rInner * Math.sin(startAngle);
    const large = (endAngle - startAngle) > Math.PI ? 1 : 0;
    return 'M ' + x1o.toFixed(2) + ' ' + y1o.toFixed(2)
      + ' A ' + rOuter + ' ' + rOuter + ' 0 ' + large + ' 1 ' + x2o.toFixed(2) + ' ' + y2o.toFixed(2)
      + ' L ' + x1i.toFixed(2) + ' ' + y1i.toFixed(2)
      + ' A ' + rInner + ' ' + rInner + ' 0 ' + large + ' 0 ' + x2i.toFixed(2) + ' ' + y2i.toFixed(2)
      + ' Z';
  }
  function renderAllocationDonut(catTotals, grand) {
    const svg    = document.getElementById('nwDonutSvg');
    const total  = document.getElementById('nwDonutTotal');
    const empty  = document.getElementById('nwDonutEmpty');
    const legend = document.getElementById('nwDonutLegend');
    const count  = document.getElementById('nwDonutCount');
    if (!svg || !total || !legend) return;

    // Build one slice per individual NW account, colored by parent category.
    // So "star one" (bank) and "Revolute" (bank) become two blue slices,
    // "vanguard" (stocks) a green slice, etc. — instead of one aggregate
    // "Bank" / "Stocks" slice each.
    const slices = [];
    NW_CATS.forEach(cat => {
      const meta = NW_SLICE_META[cat.key] || { color: '#FFFFFF' };
      const items = storeGet('nw:' + cat.key) || [];
      items.forEach((it, i) => {
        const v = Number(it.amount) || 0;
        if (v > 0) {
          slices.push({
            key: cat.key + '::' + i,
            name: String(it.name || '(unnamed)'),
            color: meta.color,
            value: v
          });
        }
      });
    });
    // Subs annualized — one aggregate slice (no per-sub breakdown here).
    const subItems = storeGet('subs') || [];
    const annualSubsCHF = subItems.reduce((s, it) => s + monthlyEquivalent(it) * 12, 0);
    if (annualSubsCHF > 0) {
      const meta = NW_SLICE_META.subs;
      slices.push({ key: 'subs', name: meta.name, color: meta.color, value: annualSubsCHF });
    }

    const sliceTotal = slices.reduce((s, x) => s + x.value, 0);

    if (!slices.length || sliceTotal <= 0) {
      svg.innerHTML = '<circle cx="70" cy="70" r="60" fill="var(--bg-secondary)"/>'
                    + '<circle cx="70" cy="70" r="44" fill="var(--bg)"/>';
      total.textContent = '—';
      empty.classList.remove('hidden');
      legend.innerHTML = '';
      count.textContent = '—';
      return;
    }
    empty.classList.add('hidden');
    total.textContent = fmtMoney(grand).split(' ')[1] || fmtMoney(grand);
    count.textContent = slices.length + ' part' + (slices.length === 1 ? '' : 's');

    // Sort largest first
    slices.sort((a, b) => b.value - a.value);
    let angle = -Math.PI / 2;
    let html = '';
    slices.forEach(s => {
      const sliceAngle = (s.value / sliceTotal) * Math.PI * 2;
      const pad = slices.length > 1 ? 0.015 : 0;
      const a1 = angle + pad;
      const a2 = angle + sliceAngle - pad;
      if (a2 > a1) {
        html += '<path d="' + donutArcPath(70, 70, 60, 44, a1, a2) + '" fill="' + s.color + '"></path>';
      }
      angle += sliceAngle;
    });
    svg.innerHTML = html;

    legend.innerHTML = slices.map(s => {
      const pct = ((s.value / sliceTotal) * 100).toFixed(1);
      return '<div class="nw-leg" style="color:' + s.color + '">'
        + '<span class="nw-leg-dot" style="background:' + s.color + '"></span>'
        + '<span class="nw-leg-name">' + escapeHtml(s.name) + '</span>'
        + '<span class="nw-leg-pct">' + pct + '%</span>'
        + '</div>';
    }).join('');
  }

  // Net-worth history chart
  const NW_HISTORY_KEY = 'nw:history';
  const NW_HISTORY_MAX = 500;
  let _histSaveTimer = null;
  function logNetWorthSnapshot(grandCHF) {
    const v = Number(grandCHF) || 0;
    const hist = storeGet(NW_HISTORY_KEY) || [];
    const last = hist[hist.length - 1];
    if (last && Math.abs((last.v || 0) - v) < 0.005) return;
    hist.push({ t: Date.now(), v: v });
    if (hist.length > NW_HISTORY_MAX) hist.splice(0, hist.length - NW_HISTORY_MAX);
    storeSet(NW_HISTORY_KEY, hist);
    clearTimeout(_histSaveTimer);
    _histSaveTimer = setTimeout(() => {
      const today = TZ.todayStr();
      FinanceData.recordHistory(today, v).catch(console.error);
    }, 2000);
  }
  function nwSmoothPath(points) {
    if (points.length < 2) return '';
    if (points.length === 2) return 'M' + points[0].x + ',' + points[0].y + ' L' + points[1].x + ',' + points[1].y;
    const d = ['M' + points[0].x + ',' + points[0].y];
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i - 1] || points[i];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2] || p2;
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      d.push('C' + c1x + ',' + c1y + ' ' + c2x + ',' + c2y + ' ' + p2.x + ',' + p2.y);
    }
    return d.join(' ');
  }
  function renderNetWorthChart() {
    const wrap = document.getElementById('nwChartWrap');
    const svg = document.getElementById('nwChartSvg');
    const linePath = document.getElementById('nwChartLine');
    const areaPath = document.getElementById('nwChartArea');
    const deltaEl = document.getElementById('nwChartDelta');
    if (!wrap || !svg || !linePath || !areaPath) return;
    const hist = storeGet(NW_HISTORY_KEY) || [];
    if (hist.length < 1) {
      wrap.classList.remove('has-data');
      linePath.setAttribute('d', '');
      areaPath.setAttribute('d', '');
      if (deltaEl) { deltaEl.textContent = '—'; deltaEl.classList.remove('up', 'down'); }
      renderChartStats([]);
      return;
    }
    wrap.classList.add('has-data');
    const first = hist[0].v;
    const last = hist[hist.length - 1].v;
    const change = last - first;
    const direction = Math.abs(change) < 0.005 ? 'flat' : (change > 0 ? 'up' : 'down');
    const color = direction === 'up' ? '#3DD0FF' : direction === 'down' ? '#FF8A6E' : 'var(--text-tertiary)';
    svg.style.color = color;
    if (deltaEl) {
      deltaEl.classList.remove('up', 'down');
      if (direction === 'up')   deltaEl.classList.add('up');
      if (direction === 'down') deltaEl.classList.add('down');
      if (direction === 'flat') {
        deltaEl.textContent = 'Flat';
      } else if (Math.abs(first) < 0.5) {
        // Baseline was effectively zero — % would be infinite. Show the
        // absolute amount instead so "added 1,276" reads clearly.
        const sign = change > 0 ? '+' : '—';
        deltaEl.textContent = sign + fmtMoney(Math.abs(change));
      } else {
        const pct = (change / Math.abs(first)) * 100;
        const sign = change > 0 ? '+' : '—';
        const absPct = Math.abs(pct);
        const pctStr = absPct >= 100 ? absPct.toFixed(0) : absPct >= 10 ? absPct.toFixed(1) : absPct.toFixed(2);
        deltaEl.textContent = sign + pctStr + '%';
      }
    }
    const W = 600, H = 200, pad = 8;
    const vals = hist.map(p => p.v);
    const minV = Math.min.apply(null, vals);
    const maxV = Math.max.apply(null, vals);
    const range = (maxV - minV) || Math.max(1, Math.abs(maxV));
    if (hist.length === 1) {
      const y = H / 2;
      linePath.setAttribute('d', 'M0,' + y + ' L' + W + ',' + y);
      areaPath.setAttribute('d', 'M0,' + y + ' L' + W + ',' + y + ' L' + W + ',' + H + ' L0,' + H + ' Z');
      renderChartStats(hist);
      return;
    }
    const points = hist.map((p, i) => ({
      x: (i / (hist.length - 1)) * W,
      y: H - pad - ((p.v - minV) / range) * (H - pad * 2)
    }));
    const lineD = nwSmoothPath(points);
    linePath.setAttribute('d', lineD);
    const lastPt = points[points.length - 1];
    const firstPt = points[0];
    areaPath.setAttribute('d', lineD + ' L' + lastPt.x + ',' + H + ' L' + firstPt.x + ',' + H + ' Z');
    renderChartStats(hist);
  }

  // Stats overlay — what 1% is worth, all-time high/low, snapshot count.
  // Reads the snapshot history (CHF base) and converts to display currency.
  function renderChartStats(hist) {
    const oneEl   = document.getElementById('nwStat1pct');
    const highEl  = document.getElementById('nwStatHigh');
    const lowEl   = document.getElementById('nwStatLow');
    const countEl = document.getElementById('nwStatCount');
    if (!oneEl) return;
    if (!hist || !hist.length) {
      oneEl.textContent = '—';
      highEl.textContent = '—';
      lowEl.textContent = '—';
      countEl.textContent = '0';
      return;
    }
    const vals = hist.map(p => p.v);
    const last = vals[vals.length - 1];
    const high = Math.max.apply(null, vals);
    const low  = Math.min.apply(null, vals);
    oneEl.textContent   = fmtMoney(last / 100);
    highEl.textContent  = fmtMoney(high);
    lowEl.textContent   = fmtMoney(low);
    countEl.textContent = String(hist.length);
  }

  NW_CATS.forEach(cat => {
    const addBtn = document.getElementById(cat.addId);
    const nameInput = document.getElementById(cat.nameId);
    const amtInput = document.getElementById(cat.amtId);
    if (!addBtn) return;
    function doAdd() {
      const n = nameInput.value.trim();
      const a = parseFloat(amtInput.value);
      if (!n || isNaN(a)) return;
      // Interpret the input in the CURRENTLY SELECTED display currency, then
      // convert to CHF for storage. So if USD is selected and user types 40000,
      // we store 40000 / USD-per-CHF rate — 31,400 CHF; displays as $40,000.
      const symbol = currencyEl ? currencyEl.value : 'CHF';
      const rate = exchangeRates[symbol] || 1;
      const amountCHF = a / rate;
      const items = storeGet('nw:' + cat.key) || [];
      const newItem = { name: n, amount: amountCHF };
      items.push(newItem);
      storeSet('nw:' + cat.key, items);
      logActivity(cat.key, n, amountCHF, 'add');
      FinanceData.addAsset(cat.key, n, amountCHF)
        .then(row => { newItem.id = row.id; })
        .catch(console.error);
      nameInput.value = ''; amtInput.value = '';
      renderAllNetWorth();
    }
    addBtn.addEventListener('click', doAdd);
    nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
    amtInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
  });

  if (currencyEl) {
    const savedCur = storeGet(CURRENCY_KEY);
    if (savedCur) currencyEl.value = savedCur;
    currencyEl.addEventListener('change', () => {
      storeSet(CURRENCY_KEY, currencyEl.value);
      renderAllNetWorth();
      renderSubs();
      _cfCcySync();
      if (_cfInited) { renderCfAll(); refreshCfSavings(); }
    });
  }

  // ============================================================
  // SUBSCRIPTIONS
  // ============================================================
  const subsList = document.getElementById('subsList');
  const subsEmpty = document.getElementById('subsEmpty');
  const subsTotal = document.getElementById('subsTotal');
  const subsYearly = document.getElementById('subsYearly');
  const subsCount = document.getElementById('subsCount');
  const subAddBtn = document.getElementById('subAddBtn');
  const subName = document.getElementById('subName');
  const subAmount = document.getElementById('subAmount');
  const subPeriod = document.getElementById('subPeriod');

  function monthlyEquivalent(item) {
    const a = Number(item.amount) || 0;
    if (item.period === 'yearly') return a / 12;
    if (item.period === 'weekly') return a * 4.345;
    return a;
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function formatRenewal(iso) {
    if (!iso) return '';
    const isoSafe = (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) ? iso + 'T00:00' : iso;
    const d = new Date(isoSafe);
    if (isNaN(d)) return iso;
    const now = new Date();
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((dayStart - todayStart) / (1000 * 60 * 60 * 24));
    const dateLabel = d.toLocaleDateString('fr-CA', { weekday: 'short', month: 'short', day: 'numeric' });
    let prefix = '';
    if (diffDays < 0) prefix = 'past · ';
    else if (diffDays === 0) prefix = 'aujourd’hui · ';
    else if (diffDays === 1) prefix = 'tomorrow · ';
    else if (diffDays <= 7) prefix = 'in ' + diffDays + 'd · ';
    return prefix + dateLabel;
  }

  function renderSubs() {
    if (!subsList) return;
    // Auto-deduct any matured renewals before painting
    processAutoDeductSubs();
    // Keep the From-account dropdown synced with current NW accounts
    populateSubFromSelect();
    const items = storeGet('subs') || [];
    subsList.innerHTML = '';
    if (!items.length) {
      subsEmpty.style.display = 'flex';
      subsTotal.innerHTML = fmtMoney(0) + ' <span style="font-size:13px;color:var(--text-tertiary);font-weight:500">/ mo</span>';
      subsYearly.textContent = '';
      subsCount.textContent = '';
      return;
    }
    subsEmpty.style.display = 'none';
    let monthly = 0;
    items.forEach((it, idx) => {
      const m = monthlyEquivalent(it);
      monthly += m;
      // Days until next renewal (rolls past dates forward by the period so
      // a "Renews Apr 28 · monthly" sub shows the *next* upcoming renewal).
      let daysToRenew = null;
      if (it.renewal && typeof nextRenewalDate === 'function') {
        const next = nextRenewalDate(it.renewal, it.period);
        if (next) {
          const now = new Date();
          const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          daysToRenew = Math.round((next.getTime() - today) / 86400000);
        }
      }
      const isUrgent = daysToRenew != null && daysToRenew <= 5;
      const row = document.createElement('div');
      row.className = 'sub-row' + (isUrgent ? ' is-urgent' : '');
      row.style.cssText = 'display:grid;grid-template-columns:1fr auto auto;align-items:center;padding:12px 14px;background:var(--bg-secondary);border-radius:var(--radius-md);margin-bottom:8px;gap:12px;';
      const renewLine = it.renewal
        ? '<div class="sub-renew-line" style="font-size:12px;color:var(--warning);margin-top:3px">↻ Renews ' + formatRenewal(it.renewal) + '</div>'
        : '';
      // Linked NW account + auto-deduct toggle pills
      let metaLine = '';
      const pills = [];
      if (it.fromCat && it.fromAccount) {
        pills.push('<span class="sub-from-pill">depuis · ' + escapeHtml(it.fromAccount) + '</span>');
      }
      pills.push(
        '<button class="sub-row-toggle' + (it.autoDeduct ? ' is-on' : '') + '" data-sub-toggle="' + idx + '" type="button" title="Déduire du compte lié à chaque renouvellement">'
        + '<span class="sub-row-toggle-dot"></span>'
        + (it.autoDeduct ? 'Auto-deduct ON' : 'Auto-deduct off')
        + '</button>'
      );
      metaLine = '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">' + pills.join('') + '</div>';

      const left = document.createElement('div');
      left.style.cssText = 'min-width:0';
      left.innerHTML = '<div style="font-weight:600;color:var(--text-primary);font-size:14px">' + escapeHtml(it.name) + '</div>' +
        '<div style="font-size:12px;color:var(--text-tertiary);margin-top:2px;text-transform:capitalize">' + it.period + '</div>' +
        renewLine +
        metaLine;
      const cost = document.createElement('div');
      cost.style.cssText = 'text-align:right;line-height:1.1';
      const bigNum = fmtMoney(m);
      const origHint = (it.entered_currency && it.entered_currency !== 'CHF' && it.entered_amount != null)
        ? '<div style="font-size:12px;color:var(--text-tertiary);margin-top:2px">billed ' + it.entered_currency + ' ' + Number(it.entered_amount).toLocaleString('en-US', { minimumFractionDigits: it.entered_amount % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 }) + ' / ' + it.period + '</div>'
        : (it.period !== 'monthly'
            ? '<div style="font-size:12px;color:var(--text-tertiary);margin-top:2px">billed ' + fmtMoney(it.amount) + ' / ' + it.period + '</div>'
            : '');
      cost.innerHTML = '<div style="font-size:20px;font-weight:700;color:var(--text-primary);font-variant-numeric:tabular-nums">' + bigNum + '</div>' +
        '<div style="font-size:12px;color:var(--text-tertiary);margin-top:1px">/ month</div>' +
        origHint;
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;flex-direction:column;gap:4px;align-items:center';
      const editBtn = document.createElement('button');
      editBtn.title = 'Modifier';
      editBtn.style.cssText = 'background:transparent;border:1px solid rgba(255,255,255,0.10);color:var(--text-tertiary);cursor:pointer;font-size:12px;padding:3px 7px;border-radius:5px;font-family:inherit;line-height:1';
      editBtn.textContent = '✏';
      editBtn.addEventListener('click', () => editSubInline(idx));
      const del = document.createElement('button');
      del.title = 'Supprimer';
      del.style.cssText = 'background:transparent;border:1px solid rgba(255,255,255,0.10);color:var(--text-tertiary);cursor:pointer;font-size:12px;padding:3px 7px;border-radius:5px;font-family:inherit;line-height:1';
      del.textContent = '×';
      del.addEventListener('click', () => {
        if (!confirm('Supprimer « ' + it.name + ' » ?')) return;
        if (it.id) FinanceData.deleteSub(it.id).catch(console.error);
        items.splice(idx, 1); storeSet('subs', items); renderSubs();
      });
      actions.appendChild(editBtn);
      actions.appendChild(del);
      row.appendChild(left); row.appendChild(cost); row.appendChild(actions);
      subsList.appendChild(row);
    });
    // Wire row-level auto-deduct toggle buttons
    subsList.querySelectorAll('[data-sub-toggle]').forEach(b => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const i = parseInt(b.dataset.subToggle, 10);
        const arr = storeGet('subs') || [];
        if (!arr[i]) return;
        if (!arr[i].autoDeduct && (!arr[i].fromCat || !arr[i].fromAccount)) {
          alert('Choisis d’abord le compte à débiter, avec le bouton Modifier.');
          return;
        }
        arr[i].autoDeduct = !arr[i].autoDeduct;
        storeSet('subs', arr);
        if (arr[i].id) FinanceData.updateSub(arr[i].id, { auto_deduct: arr[i].autoDeduct }).catch(console.error);
        renderSubs();
      });
    });
    subsTotal.innerHTML = fmtMoney(monthly) + ' <span style="font-size:13px;color:var(--text-tertiary);font-weight:500">/ mo</span>';
    subsYearly.textContent = '~' + fmtMoney(monthly * 12) + ' per year';
    subsCount.textContent = items.length + (items.length === 1 ? ' subscription' : ' subscriptions');
    // Re-render the donut so the subs slice updates with the latest annualized total
    if (typeof renderAllNetWorth === 'function') renderAllNetWorth();
  }

  // ============================================================
  // Build/refresh the From-account dropdown in the subs add form,
  // mirroring the same source-of-truth used by the orders form.
  // ============================================================
  function populateSubFromSelect() {
    const sel = document.getElementById('subFromCat');
    if (!sel) return;
    const prev = sel.value;
    const accounts = (typeof listAllNwAccounts === 'function') ? listAllNwAccounts() : [];
    const ICONS = { bank: '🏦', stocks: '📈', crypto: '🪙', other: '💼' };
    if (!accounts.length) {
      sel.innerHTML = '<option value="">Aucun compte</option>';
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    sel.innerHTML = accounts.map(a => {
      const value = a.catKey + '::' + a.itemName;
      return '<option value="' + value + '">' + ICONS[a.catKey] + ' ' + escapeHtml(a.itemName) + '</option>';
    }).join('');
    if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
  }

  // ============================================================
  // AUTO-DEDUCT — runs every time subs are rendered. For each sub
  // whose autoDeduct is ON and whose renewal date has arrived (or
  // passed), subtract the bill from the linked NW account, log the
  // activity, and roll the renewal date forward to the next cycle.
  // Idempotent via `lastDeductedAt` so refreshing the page doesn't
  // double-charge.
  // ============================================================
  function processAutoDeductSubs() {
    const items = storeGet('subs') || [];
    if (!items.length) return false;
    const now = new Date();
    const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let changed = false;
    const changedSubIds = new Set();
    items.forEach(it => {
      if (!it.autoDeduct || !it.renewal || !it.fromCat || !it.fromAccount) return;
      const isoSafe = (typeof it.renewal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(it.renewal)) ? it.renewal + 'T00:00' : it.renewal;
      let renewalDate = new Date(isoSafe);
      if (isNaN(renewalDate)) return;
      let safety = 0;
      while (renewalDate.getTime() <= todayMs && safety++ < 200) {
        const renewalMs = new Date(renewalDate.getFullYear(), renewalDate.getMonth(), renewalDate.getDate()).getTime();
        if (!(it.lastDeductedAt && it.lastDeductedAt >= renewalMs)) {
          const nwItems = storeGet('nw:' + it.fromCat) || [];
          const idx = nwItems.findIndex(x => String(x.name) === String(it.fromAccount));
          if (idx < 0) break;
          const cost = Number(it.amount) || 0;
          nwItems[idx].amount = (Number(nwItems[idx].amount) || 0) - cost;
          storeSet('nw:' + it.fromCat, nwItems);
          logActivity(it.fromCat, nwItems[idx].name, -cost, 'edit');
          if (nwItems[idx].id) FinanceData.updateAsset(nwItems[idx].id, { amount: nwItems[idx].amount }).catch(console.error);
          it.lastDeductedAt = renewalMs;
          changed = true;
          if (it.id) changedSubIds.add(it.id);
        }
        if (it.period === 'weekly') renewalDate.setDate(renewalDate.getDate() + 7);
        else if (it.period === 'yearly') renewalDate.setFullYear(renewalDate.getFullYear() + 1);
        else renewalDate.setMonth(renewalDate.getMonth() + 1);
      }
      const newRenewal = renewalDate.getFullYear() + '-' + String(renewalDate.getMonth() + 1).padStart(2, '0') + '-' + String(renewalDate.getDate()).padStart(2, '0');
      if (newRenewal !== it.renewal) {
        it.renewal = newRenewal;
        changed = true;
        if (it.id) changedSubIds.add(it.id);
      }
    });
    if (changed) {
      storeSet('subs', items);
      items.filter(it => it.id && changedSubIds.has(it.id)).forEach(it => {
        FinanceData.updateSub(it.id, {
          renewal: it.renewal,
          last_deducted_at: it.lastDeductedAt ? new Date(it.lastDeductedAt).toISOString() : null
        }).catch(console.error);
      });
    }
    return changed;
  }

  function editSubInline(idx) {
    const items = storeGet('subs') || [];
    const it = items[idx];
    if (!it) return;
    const rows = subsList.querySelectorAll('.sub-row');
    const row = rows[idx];
    if (!row) return;
    const enteredCcy = it.entered_currency || 'CHF';
    const enteredAmt = it.entered_amount != null ? it.entered_amount : it.amount;
    const periodOpts = ['monthly','yearly','weekly'].map(p =>
      '<option value="' + p + '"' + (p === it.period ? ' selected' : '') + '>' + p.charAt(0).toUpperCase() + p.slice(1) + '</option>'
    ).join('');
    const ccyOpts = ['CHF','USD','EUR','GBP'].map(c =>
      '<option value="' + c + '"' + (c === enteredCcy ? ' selected' : '') + '>' + c + '</option>'
    ).join('');
    // Build From-account options from the live NW accounts
    const accounts = (typeof listAllNwAccounts === 'function') ? listAllNwAccounts() : [];
    const ICONS = { bank: '🏦', stocks: '📈', crypto: '🪙', other: '💼' };
    const currentFrom = (it.fromCat && it.fromAccount) ? (it.fromCat + '::' + it.fromAccount) : '';
    const fromOpts = '<option value="">Aucun compte lié</option>' + accounts.map(a => {
      const v = a.catKey + '::' + a.itemName;
      return '<option value="' + v + '"' + (v === currentFrom ? ' selected' : '') + '>' + ICONS[a.catKey] + ' ' + escapeHtml(a.itemName) + '</option>';
    }).join('');
    row.innerHTML = '';
    row.style.gridTemplateColumns = '1fr';
    row.style.padding = '14px';
    const form = document.createElement('div');
    form.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center';
    form.innerHTML =
      '<input type="text" class="se-name" value="' + escapeHtml(it.name) + '" style="flex:1.5;min-width:120px;padding:6px 10px;border:0.5px solid rgba(255,255,255,0.10);border-radius:var(--radius-md);font-size:12px;font-family:inherit;background:var(--bg-card);color:var(--text-primary)" />' +
      '<input type="number" step="0.01" class="se-amt" value="' + Number(enteredAmt).toFixed(2) + '" style="width:90px;padding:6px 10px;border:0.5px solid rgba(255,255,255,0.10);border-radius:var(--radius-md);font-size:12px;font-family:inherit;background:var(--bg-card);color:var(--text-primary)" />' +
      '<select class="se-ccy" style="padding:6px 10px;border:0.5px solid rgba(255,255,255,0.10);border-radius:var(--radius-md);font-size:12px;font-family:inherit;background:var(--bg-card);color:var(--text-primary)">' + ccyOpts + '</select>' +
      '<select class="se-per" style="padding:6px 10px;border:0.5px solid rgba(255,255,255,0.10);border-radius:var(--radius-md);font-size:12px;font-family:inherit;background:var(--bg-card);color:var(--text-primary)">' + periodOpts + '</select>' +
      '<label class="date-field" style="min-width:140px"><span class="date-emoji" aria-hidden="true">📅</span><input type="date" class="se-ren" value="' + (it.renewal && /^\d{4}-\d{2}-\d{2}/.test(it.renewal) ? it.renewal.slice(0,10) : '') + '" /></label>' +
      '<select class="se-from" style="padding:6px 10px;border:0.5px solid rgba(255,255,255,0.10);border-radius:var(--radius-md);font-size:12px;font-family:inherit;background:var(--bg-card);color:var(--text-primary);min-width:130px">' + fromOpts + '</select>' +
      '<label class="sub-auto-toggle" style="padding:6px 10px"><input type="checkbox" class="se-auto"' + (it.autoDeduct ? ' checked' : '') + ' /><span class="sub-auto-track"><span class="sub-auto-thumb"></span></span><span class="sub-auto-label">Auto-deduct</span></label>' +
      '<button class="se-save quick-add-btn">Enregistrer</button>' +
      '<button class="se-cancel" style="background:transparent;border:1px solid rgba(255,255,255,0.10);color:var(--text-tertiary);cursor:pointer;font-size:12px;padding:6px 10px;border-radius:var(--radius-md);font-family:inherit">Annuler</button>';
    row.appendChild(form);
    const save = () => {
      const newName = row.querySelector('.se-name').value.trim();
      const newAmtRaw = parseFloat(row.querySelector('.se-amt').value);
      const newCcy = row.querySelector('.se-ccy').value;
      const newPer = row.querySelector('.se-per').value;
      const newRen = row.querySelector('.se-ren').value || null;
      const newFromVal = row.querySelector('.se-from').value;
      const newAuto = row.querySelector('.se-auto').checked;
      let newFromCat = null, newFromAccount = null;
      if (newFromVal) {
        const ix = newFromVal.indexOf('::');
        if (ix > 0) { newFromCat = newFromVal.slice(0, ix); newFromAccount = newFromVal.slice(ix + 2); }
      }
      if (newAuto && (!newFromCat || !newFromAccount)) {
        alert('Choisis le compte à débiter.');
        return;
      }
      if (!newName || isNaN(newAmtRaw)) return;
      const rate = exchangeRates[newCcy] || 1;
      const updatedSub = { ...it, name: newName, amount: newAmtRaw / rate, period: newPer, renewal: newRen, entered_amount: newAmtRaw, entered_currency: newCcy, fromCat: newFromCat, fromAccount: newFromAccount, autoDeduct: newAuto };
      items[idx] = updatedSub;
      storeSet('subs', items);
      if (it.id) FinanceData.updateSub(it.id, {
        name: newName, amount: newAmtRaw / rate, period: newPer, renewal: newRen,
        entered_amount: newAmtRaw, entered_currency: newCcy,
        from_cat: newFromCat, from_account: newFromAccount, auto_deduct: newAuto
      }).catch(console.error);
      renderSubs();
    };
    const cancel = () => renderSubs();
    row.querySelector('.se-save').addEventListener('click', save);
    row.querySelector('.se-cancel').addEventListener('click', cancel);
    row.querySelectorAll('input').forEach(i => {
      i.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') save();
        else if (e.key === 'Escape') cancel();
      });
    });
    row.querySelector('.se-name').focus();
  }

  function doSubAdd() {
    try {
      const nEl = document.getElementById('subName');
      const aEl = document.getElementById('subAmount');
      const ccEl = document.getElementById('subCurrency');
      const pEl = document.getElementById('subPeriod');
      const rEl = document.getElementById('subRenewal');
      const fEl = document.getElementById('subFromCat');
      const tEl = document.getElementById('subAutoDeduct');
      if (!nEl || !aEl) return;
      const n = (nEl.value || '').trim();
      const aRaw = parseFloat(aEl.value);
      if (!n || isNaN(aRaw)) { nEl.focus(); return; }
      const enteredCcy = ccEl ? ccEl.value : 'CHF';
      const rate = exchangeRates[enteredCcy] || 1;
      const amountCHF = aRaw / rate;
      // Parse "From" selection — value is "catKey::accountName"
      let fromCat = null, fromAccount = null;
      if (fEl && fEl.value) {
        const ix = fEl.value.indexOf('::');
        if (ix > 0) { fromCat = fEl.value.slice(0, ix); fromAccount = fEl.value.slice(ix + 2); }
      }
      const autoDeduct = !!(tEl && tEl.checked);
      // Guard: auto-deduct requires a linked account
      if (autoDeduct && (!fromCat || !fromAccount)) {
        alert('Choisis d’abord le compte à débiter.');
        return;
      }
      const items = storeGet('subs') || [];
      const newSub = {
        name: n, amount: amountCHF,
        period: pEl ? pEl.value : 'monthly',
        renewal: rEl && rEl.value ? rEl.value : null,
        entered_amount: aRaw, entered_currency: enteredCcy,
        fromCat: fromCat, fromAccount: fromAccount,
        autoDeduct: autoDeduct, lastDeductedAt: null
      };
      items.push(newSub);
      storeSet('subs', items);
      FinanceData.addSub({
        name: newSub.name, amount: newSub.amount, period: newSub.period,
        renewal: newSub.renewal, entered_amount: newSub.entered_amount, entered_currency: newSub.entered_currency,
        from_cat: newSub.fromCat, from_account: newSub.fromAccount,
        auto_deduct: newSub.autoDeduct, last_deducted_at: null
      }).then(row => { newSub.id = row.id; }).catch(console.error);
      nEl.value = ''; aEl.value = '';
      if (rEl) rEl.value = '';
      if (tEl) tEl.checked = false;
      renderSubs();
    } catch (e) { console.error('subAdd failed', e); }
  }
  // Add button uses event delegation (see safety-net at the bottom).
  // Enter key on the inputs still triggers add directly.
  if (subName)   subName.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubAdd(); });
  if (subAmount) subAmount.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubAdd(); });

  // ============================================================
  // WISHLIST — items with % of net worth.
  // Each item is { name, amountCHF, ts, ccy }. Stored in 'wishlist'.
  // Colors: <5% green, 5-25% amber, >25% red.
  // ============================================================
  // NOTE: don't use consts here — renderWishlist gets called from inside
  // renderAllNetWorth which runs BEFORE this section's code (temporal dead
  // zone). All DOM lookups happen inside the function body instead.
  function nwGrandCHF() {
    let g = 0;
    NW_CATS.forEach(cat => {
      const items = storeGet('nw:' + cat.key) || [];
      items.forEach(it => { g += Number(it.amount) || 0; });
    });
    return g;
  }
  function pctClass(pct) {
    if (pct < 5)  return 'good';
    if (pct < 25) return 'warn';
    return 'bad';
  }
  function renderWishlist() {
    const wishList    = document.getElementById('wishList');
    const wishEmpty   = document.getElementById('wishEmpty');
    const wishTotalEl = document.getElementById('wishTotal');
    const wishPctEl   = document.getElementById('wishPctOfNw');
    const wishCountEl = document.getElementById('wishCount');
    const heroPctEl   = document.getElementById('wishPctOfNwHero');
    const heroFill    = document.getElementById('wishHeroFill');
    if (!wishList) return;
    const items = storeGet('wishlist') || [];
    const grand = nwGrandCHF();
    let total = 0;
    items.forEach(it => { total += Number(it.amount) || 0; });

    // Hero: total + huge % + color-coded
    if (wishTotalEl) wishTotalEl.textContent = fmtMoney(total);
    if (grand > 0) {
      const pct = (total / grand) * 100;
      const cls = pctClass(pct);
      if (heroPctEl) {
        heroPctEl.textContent = pct.toFixed(2) + '%';
        heroPctEl.className = 'wish-hero-pct-num' + (cls === 'good' ? '' : (cls === 'warn' ? ' warn' : ' bad'));
      }
      if (heroFill) heroFill.style.width = Math.min(100, pct) + '%';
      if (wishPctEl) wishPctEl.textContent = 'Tes envies représentent ' + pct.toFixed(2) + '% of your ' + fmtMoney(grand) + ' net worth';
    } else {
      if (heroPctEl) { heroPctEl.textContent = '—'; heroPctEl.className = 'wish-hero-pct-num'; }
      if (heroFill) heroFill.style.width = '0%';
      if (wishPctEl) wishPctEl.textContent = 'Ajoute d’abord tes comptes pour voir le %';
    }
    if (wishCountEl) wishCountEl.textContent = items.length + (items.length === 1 ? ' item' : ' items');

    wishList.innerHTML = '';
    if (!items.length) { if (wishEmpty) wishEmpty.classList.remove('hidden'); return; }
    if (wishEmpty) wishEmpty.classList.add('hidden');

    // Sort largest first so the biggest dreams sit at the top
    items.slice().sort((a, b) => (b.amount || 0) - (a.amount || 0)).forEach((it) => {
      const idx = items.indexOf(it);
      const cost = Number(it.amount) || 0;
      const pct = grand > 0 ? (cost / grand) * 100 : null;
      const cls = pct == null ? 'flat' : pctClass(pct);
      const pctText = pct == null ? '—' : pct.toFixed(2) + '%';
      const fillPct = Math.min(100, pct == null ? 0 : pct);
      const monthsToSave = (grand > 0 && cost > 0) ? Math.ceil(cost / Math.max(1, grand * 0.05)) : null; // rough: if you saved 5%/mo
      const row = document.createElement('div');
      row.className = 'wish-row';
      row.innerHTML =
          '<div class="wish-row-h">'
        + '<div class="wish-row-info">'
        +   '<div class="wish-row-name">' + escapeHtml(it.name) + '</div>'
        +   '<div class="wish-row-meta">' + (it.entered_currency || 'CHF') + ' ' + Number(it.entered_amount != null ? it.entered_amount : it.amount).toLocaleString('en-US', {maximumFractionDigits: 2}) + ' · added ' + fmtActivityDate(it.ts || Date.now()) + '</div>'
        + '</div>'
        + '<div class="wish-row-amt-wrap">'
        +   '<div class="wish-row-amt">' + fmtMoney(cost) + '</div>'
        +   '<div class="wish-row-pct ' + cls + '">' + pctText + ' of NW</div>'
        + '</div>'
        + '<button class="wish-row-x" data-i="' + idx + '" aria-label="Retirer">×</button>'
        + '</div>'
        + '<div class="wish-row-bar"><div class="wish-row-bar-fill ' + cls + '" style="width:' + fillPct + '%"></div></div>';
      wishList.appendChild(row);
    });
    wishList.querySelectorAll('.wish-row-x').forEach(b => {
      b.addEventListener('click', () => {
        const i = parseInt(b.dataset.i, 10);
        const arr = storeGet('wishlist') || [];
        const removed = arr[i];
        arr.splice(i, 1);
        storeSet('wishlist', arr);
        if (removed && removed.id) FinanceData.deleteWishlistItem(removed.id).catch(console.error);
        renderWishlist();
      });
    });
  }
  function doWishAdd() {
    try {
      const nEl = document.getElementById('wishName');
      const aEl = document.getElementById('wishAmount');
      const cEl = document.getElementById('wishCurrency');
      if (!nEl || !aEl) return;
      const n = (nEl.value || '').trim();
      const aRaw = parseFloat(aEl.value);
      if (!n || isNaN(aRaw)) { nEl.focus(); return; }
      const enteredCcy = cEl ? cEl.value : 'CHF';
      const rate = exchangeRates[enteredCcy] || 1;
      const amountCHF = aRaw / rate;
      const arr = storeGet('wishlist') || [];
      const newWish = {
        name: n, amount: amountCHF, ts: Date.now(),
        entered_amount: aRaw, entered_currency: enteredCcy
      };
      arr.push(newWish);
      storeSet('wishlist', arr);
      FinanceData.addWishlistItem({
        name: newWish.name, amount: newWish.amount,
        entered_amount: newWish.entered_amount, entered_currency: newWish.entered_currency
      }).then(row => { newWish.id = row.id; }).catch(console.error);
      nEl.value = ''; aEl.value = '';
      renderWishlist();
    } catch (e) { console.error('wishAdd failed', e); }
  }
  // Add button uses inline onclick + delegation. Enter on the inputs:
  const _wishName   = document.getElementById('wishName');
  const _wishAmount = document.getElementById('wishAmount');
  if (_wishName)   _wishName.addEventListener('keydown', (e) => { if (e.key === 'Enter') doWishAdd(); });
  if (_wishAmount) _wishAmount.addEventListener('keydown', (e) => { if (e.key === 'Enter') doWishAdd(); });

  // ============================================================
  // ADD-BUTTON BULLETPROOFING — three independent paths:
  //   1. inline onclick attribute (in the HTML) calls window.__addX
  //   2. document-level click delegation matches by id
  //   3. Enter-key on the inputs (already wired above)
  // Any one working is enough — but together they're impossible to break.
  // ============================================================
  window.__addSub  = doSubAdd;
  window.__addWish = doWishAdd;
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    // Skip if the button already has an inline onclick (it'll fire that itself).
    if (t.hasAttribute('onclick')) return;
    if (t.id === 'subAddBtn')  { e.preventDefault(); doSubAdd();  }
    if (t.id === 'wishAddBtn') { e.preventDefault(); doWishAdd(); }
  });

  // ============================================================
  // INCOMING ORDERS — full-spec: name, cost (CHF base), currency,
  // fromCat, expectedDate, ts. Stored under 'incoming_orders'.
  // (ORD_FROM_META is declared at the top of this IIFE — see the
  // header — because renderOrders runs as part of the very first
  // renderAllNetWorth, which fires *before* this section is reached.
  // Declaring it here would put it in the TDZ for that first call
  // and crash the whole script if any orders were already saved.)
  // ============================================================
  function ordPctClass(pct) {
    if (pct < 5)  return 'good';
    if (pct < 25) return 'warn';
    return 'bad';
  }
  function ordFmtArrival(iso) {
    if (!iso) return null;
    const isoSafe = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T00:00' : iso;
    const d = new Date(isoSafe);
    if (isNaN(d)) return null;
    const now = new Date();
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((dayStart - todayStart) / 86400000);
    const dateLabel = d.toLocaleDateString('fr-CA', { weekday: 'short', month: 'short', day: 'numeric' });
    let cls = '', prefix = '';
    if (diffDays < 0)        { cls = 'past';  prefix = 'late · '; }
    else if (diffDays === 0) { cls = 'today'; prefix = 'aujourd’hui · '; }
    else if (diffDays === 1) { cls = 'soon';  prefix = 'tomorrow · '; }
    else if (diffDays <= 7)  { cls = 'soon';  prefix = 'in ' + diffDays + 'd · '; }
    return { cls, label: prefix + dateLabel };
  }
  // Build the flat list of every NW account (across all 4 categories) so
  // both the "From" dropdown on the add form AND the deduct chooser share
  // the same source of truth.
  function listAllNwAccounts() {
    const out = [];
    NW_CATS.forEach(cat => {
      const items = storeGet('nw:' + cat.key) || [];
      items.forEach((it, idx) => {
        out.push({
          catKey: cat.key,
          itemIdx: idx,
          itemName: String(it.name || ''),
          amountCHF: Number(it.amount) || 0
        });
      });
    });
    return out;
  }
  // Refill the order add-form's "From" select with the user's actual NW
  // accounts, preserving the current selection if that account still exists.
  function populateOrdFromSelect() {
    const sel = document.getElementById('ordFromCat');
    if (!sel) return;
    const accounts = listAllNwAccounts();
    const prev = sel.value;
    const ICONS = { bank: '🏦', stocks: '📈', crypto: '🪙', other: '💼' };
    if (!accounts.length) {
      sel.innerHTML = '<option value="">Aucun compte</option>';
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    sel.innerHTML = accounts.map(a => {
      const value = a.catKey + '::' + a.itemName;
      return '<option value="' + value + '">' + ICONS[a.catKey] + ' ' + escapeHtml(a.itemName) + '</option>';
    }).join('');
    if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
  }
  function renderOrders() {
    const list = document.getElementById('ordList');
    const empty = document.getElementById('ordEmpty');
    const count = document.getElementById('ordCount');
    if (!list) return;
    // Refresh the "From" dropdown so newly added/renamed/deleted NW accounts show up.
    populateOrdFromSelect();
    const items = storeGet('incoming_orders') || [];
    const grand = nwGrandCHF();
    if (count) count.textContent = items.length + (items.length === 1 ? ' item' : ' items');
    // Always clear before painting — earlier this re-rendered as an APPEND
    // (so every NW change duplicated the cards). Now it's an idempotent paint.
    list.innerHTML = '';
    if (!items.length) {
      if (empty) empty.classList.remove('hidden');
      return;
    }
    if (empty) empty.classList.add('hidden');
    // Sort: arrival date soonest first, undated last
    items.slice().sort((a, b) => {
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date.localeCompare(b.date);
    }).forEach(o => {
      const cost = Number(o.amount) || 0;
      const isDeducted = !!o.deductedAt;
      // Use frozen pct once deducted; live pct otherwise.
      let pct, pctText, pctCls;
      if (isDeducted && typeof o.pctAtDeduction === 'number') {
        pct = o.pctAtDeduction;
        pctText = pct.toFixed(2) + '% of NW';
        pctCls = ordPctClass(pct) + ' frozen';
      } else if (grand > 0) {
        pct = (cost / grand) * 100;
        pctText = pct.toFixed(2) + '% of NW';
        pctCls = ordPctClass(pct);
      } else {
        pct = null;
        pctText = '— of NW';
        pctCls = '';
      }
      const fromMeta = ORD_FROM_META[o.fromCat] || ORD_FROM_META.bank;
      const fromAccountLabel = o.fromAccount ? escapeHtml(o.fromAccount) : fromMeta.name;
      const arr = ordFmtArrival(o.date);
      const arrHtml = arr
        ? '<span class="ord-meta-pill date ' + arr.cls + '">' + arr.label + '</span>'
        : '<span class="ord-meta-pill date">date d’arrivée inconnue</span>';
      const row = document.createElement('div');
      row.className = 'ord-card cat-' + (o.fromCat || 'bank') + (isDeducted ? ' is-deducted' : '');
      const footHtml = isDeducted
        ? '<div class="ord-card-foot">'
          +   '<span class="ord-deducted-pill">Deducted from ' + escapeHtml(o.deductedFrom && o.deductedFrom.name ? o.deductedFrom.name : fromAccountLabel) + '</span>'
          +   '<button class="ord-deduct-undo" data-undo-id="' + o.id + '">Undo</button>'
          + '</div>'
        : '<div class="ord-card-foot">'
          +   '<button class="ord-deduct-btn" data-deduct-id="' + o.id + '">− Déduire du patrimoine</button>'
          + '</div>';
      row.innerHTML =
          '<div class="ord-card-h">'
        +   '<div class="ord-card-name">' + escapeHtml(o.name) + '</div>'
        +   '<div class="ord-card-amt">' + fmtMoney(cost) + '</div>'
        +   '<button class="ord-card-x" data-id="' + o.id + '" aria-label="Retirer">×</button>'
        + '</div>'
        + '<div class="ord-card-meta">'
        +   '<span class="ord-meta-pill from">depuis · ' + fromAccountLabel + '</span>'
        +   '<span class="ord-meta-pill pct ' + pctCls + '">' + pctText + '</span>'
        +   arrHtml
        + '</div>'
        + footHtml;
      list.appendChild(row);
    });
    // Wire up delete (×), deduct, and undo buttons.
    list.querySelectorAll('.ord-card-x').forEach(b => {
      b.addEventListener('click', () => {
        const id = b.dataset.id;
        const arr = (storeGet('incoming_orders') || []).filter(x => x.id !== id);
        storeSet('incoming_orders', arr);
        if (!id.startsWith('tmp_')) FinanceData.deleteOrder(id).catch(console.error);
        renderOrders();
      });
    });
    list.querySelectorAll('.ord-deduct-btn').forEach(b => {
      b.addEventListener('click', () => openDeductChooser(b.dataset.deductId, b.closest('.ord-card')));
    });
    list.querySelectorAll('.ord-deduct-undo').forEach(b => {
      b.addEventListener('click', () => undoDeduct(b.dataset.undoId));
    });
  }
  // ============================================================
  // DEDUCT — open the inline chooser of NW accounts. Picking one
  // subtracts the order amount from that account (in CHF), logs the
  // activity, freezes the order's % at the moment of deduction, and
  // marks the order as deducted (with no further % updates).
  // ============================================================
  function openDeductChooser(orderId, cardEl) {
    if (!cardEl) return;
    // Toggle: if a chooser already exists in this card, remove it.
    const existing = cardEl.querySelector('.ord-deduct-chooser');
    if (existing) { existing.remove(); return; }
    const order = (storeGet('incoming_orders') || []).find(x => x.id === orderId);
    if (!order) return;
    const accounts = listAllNwAccounts();
    if (!accounts.length) {
      alert('Ajoute au moins un compte avant de déduire.');
      return;
    }
    const ICONS = { bank: '🏦', stocks: '📈', crypto: '🪙', other: '💼' };
    const cost = Number(order.amount) || 0;
    const optsHtml = accounts.map(a => {
      const insufficient = a.amountCHF < cost - 0.005;
      const cls = 'ord-deduct-opt' + (insufficient ? ' insufficient' : '');
      return '<button class="' + cls + '" '
        + 'data-cat="' + a.catKey + '" '
        + 'data-name="' + escapeHtml(a.itemName) + '" '
        + (insufficient ? 'data-insuf="1" ' : '')
        + '>'
        + ICONS[a.catKey] + ' ' + escapeHtml(a.itemName)
        + '<small>' + fmtMoney(a.amountCHF) + (insufficient ? ' · pas assez' : ' available') + '</small>'
        + '</button>';
    }).join('');
    const chooser = document.createElement('div');
    chooser.className = 'ord-deduct-chooser';
    chooser.innerHTML =
        '<div class="ord-deduct-chooser-title">Déduire ' + fmtMoney(cost) + ' de…</div>'
      + '<div class="ord-deduct-options">' + optsHtml + '</div>'
      + '<button class="ord-deduct-cancel" type="button">Annuler</button>';
    cardEl.appendChild(chooser);
    chooser.querySelectorAll('.ord-deduct-opt').forEach(b => {
      b.addEventListener('click', () => {
        if (b.dataset.insuf === '1') {
          if (!confirm('That account doesn\'t have enough — deduct anyway? (it will go negative)')) return;
        }
        confirmDeduct(orderId, b.dataset.cat, b.dataset.name);
      });
    });
    chooser.querySelector('.ord-deduct-cancel').addEventListener('click', () => chooser.remove());
  }
  function confirmDeduct(orderId, catKey, itemName) {
    const orders = storeGet('incoming_orders') || [];
    const oIdx = orders.findIndex(x => x.id === orderId);
    if (oIdx < 0) return;
    const order = orders[oIdx];
    if (order.deductedAt) return; // already deducted
    const items = storeGet('nw:' + catKey) || [];
    const itemIdx = items.findIndex(it => String(it.name) === String(itemName));
    if (itemIdx < 0) {
      alert('Ce compte n’existe plus. Recharge la page.');
      return;
    }
    const cost = Number(order.amount) || 0;
    const grandBefore = nwGrandCHF();
    const pctAtDeduction = grandBefore > 0 ? (cost / grandBefore) * 100 : 0;
    // Subtract from the chosen NW account
    items[itemIdx].amount = (Number(items[itemIdx].amount) || 0) - cost;
    storeSet('nw:' + catKey, items);
    logActivity(catKey, items[itemIdx].name, -cost, 'edit');
    if (items[itemIdx].id) FinanceData.updateAsset(items[itemIdx].id, { amount: items[itemIdx].amount }).catch(console.error);
    // Mark the order as deducted with frozen %
    const deductedAt = Date.now();
    const deductedFrom = { cat: catKey, name: items[itemIdx].name };
    orders[oIdx] = { ...order, deductedAt, pctAtDeduction, deductedFrom };
    storeSet('incoming_orders', orders);
    if (order.id && !String(order.id).startsWith('tmp_')) FinanceData.updateOrder(order.id, {
      deducted_at: new Date(deductedAt).toISOString(),
      pct_at_deduction: pctAtDeduction,
      deducted_from: deductedFrom
    }).catch(console.error);
    renderAllNetWorth();   // re-paints NW totals, donut, activity, and orders
  }
  function undoDeduct(orderId) {
    const orders = storeGet('incoming_orders') || [];
    const oIdx = orders.findIndex(x => x.id === orderId);
    if (oIdx < 0) return;
    const order = orders[oIdx];
    if (!order.deductedAt || !order.deductedFrom) return;
    const cost = Number(order.amount) || 0;
    const items = storeGet('nw:' + order.deductedFrom.cat) || [];
    const itemIdx = items.findIndex(it => String(it.name) === String(order.deductedFrom.name));
    if (itemIdx >= 0) {
      items[itemIdx].amount = (Number(items[itemIdx].amount) || 0) + cost;
      storeSet('nw:' + order.deductedFrom.cat, items);
      logActivity(order.deductedFrom.cat, items[itemIdx].name, cost, 'edit');
      if (items[itemIdx].id) FinanceData.updateAsset(items[itemIdx].id, { amount: items[itemIdx].amount }).catch(console.error);
    }
    orders[oIdx] = { ...order, deductedAt: null, pctAtDeduction: null, deductedFrom: null };
    storeSet('incoming_orders', orders);
    if (order.id && !String(order.id).startsWith('tmp_')) FinanceData.updateOrder(order.id, { deducted_at: null, pct_at_deduction: null, deducted_from: null }).catch(console.error);
    renderAllNetWorth();
  }
  // Wire renderOrders into the global render so it stays in sync with NW changes
  // The "From" select uses values like "bank::star one". Split into parts.
  function parseFromValue(v) {
    const s = String(v || '');
    const ix = s.indexOf('::');
    if (ix < 0) return { cat: 'bank', name: '' };
    return { cat: s.slice(0, ix), name: s.slice(ix + 2) };
  }
  // Live preview on the add card — updates as user types the cost
  function updateOrdPreview() {
    const costEl = document.getElementById('ordCost');
    const ccyEl  = document.getElementById('ordCurrency');
    const fromEl = document.getElementById('ordFromCat');
    const prev   = document.getElementById('ordAddPreview');
    if (!prev) return;
    const aRaw = parseFloat(costEl && costEl.value);
    if (!costEl || isNaN(aRaw) || aRaw <= 0) {
      prev.textContent = 'Entre un prix pour voir sa part de ton patrimoine.';
      prev.className = 'ord-add-preview';
      return;
    }
    const ccy = ccyEl ? ccyEl.value : 'CHF';
    const rate = exchangeRates[ccy] || 1;
    const amountCHF = aRaw / rate;
    const grand = nwGrandCHF();
    const parsed = parseFromValue(fromEl ? fromEl.value : '');
    const fromName = parsed.name || (ORD_FROM_META[parsed.cat] || ORD_FROM_META.bank).name;
    if (grand > 0) {
      const pct = (amountCHF / grand) * 100;
      const cls = ordPctClass(pct);
      prev.textContent = fmtMoney(amountCHF) + ' from ' + fromName + ' · ' + pct.toFixed(2) + '% of your ' + fmtMoney(grand) + ' net worth';
      prev.className = 'ord-add-preview ' + (cls === 'good' ? '' : cls);
    } else {
      prev.textContent = fmtMoney(amountCHF) + ' from ' + fromName + ' · add net worth first to see %';
      prev.className = 'ord-add-preview';
    }
  }
  function doOrdAdd() {
    try {
      const nEl = document.getElementById('ordName');
      const aEl = document.getElementById('ordCost');
      const cEl = document.getElementById('ordCurrency');
      const fEl = document.getElementById('ordFromCat');
      const dEl = document.getElementById('ordArrival');
      if (!nEl || !aEl) return;
      const n = (nEl.value || '').trim();
      const aRaw = parseFloat(aEl.value);
      if (!n || isNaN(aRaw)) { nEl.focus(); return; }
      const ccy = cEl ? cEl.value : 'CHF';
      const rate = exchangeRates[ccy] || 1;
      const amountCHF = aRaw / rate;
      const parsed = parseFromValue(fEl ? fEl.value : '');
      const arr = storeGet('incoming_orders') || [];
      const newOrd = {
        id: 'tmp_' + Date.now(),
        name: n, amount: amountCHF, entered_amount: aRaw, entered_currency: ccy,
        fromCat: parsed.cat || 'bank', fromAccount: parsed.name || null,
        date: dEl && dEl.value ? dEl.value : null, ts: Date.now(),
        deductedAt: null, pctAtDeduction: null, deductedFrom: null
      };
      arr.push(newOrd);
      storeSet('incoming_orders', arr);
      FinanceData.addOrder({
        name: newOrd.name, amount: newOrd.amount, entered_amount: newOrd.entered_amount,
        entered_currency: newOrd.entered_currency, from_cat: newOrd.fromCat,
        from_account: newOrd.fromAccount, date: newOrd.date
      }).then(row => { newOrd.id = row.id; }).catch(console.error);
      nEl.value = ''; aEl.value = '';
      if (dEl) dEl.value = '';
      updateOrdPreview();
      renderOrders();
    } catch (e) { console.error('ordAdd failed', e); }
  }
  window.__addOrder = doOrdAdd;
  // Wire live-preview listeners
  ['ordCost','ordCurrency','ordFromCat'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateOrdPreview);
    if (el) el.addEventListener('change', updateOrdPreview);
  });
  ['ordName','ordCost'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('keydown', e => { if (e.key === 'Enter') doOrdAdd(); });
  });

  // ============================================================
  // FINANCE TICKER — rotates through upcoming subscription renewals
  // every 5 seconds. Flashes red whenever the currently displayed sub
  // renews in 5 days or fewer. Hides itself if there are no renewals.
  // ============================================================
  // Roll a renewal date forward by the period until it's >= today, so a
  // sub that renewed Apr 28 (monthly) auto-shows the next renewal date
  // instead of "past". Returns a Date.
  function nextRenewalDate(isoDate, period) {
    const isoSafe = (typeof isoDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) ? isoDate + 'T00:00' : isoDate;
    let d = new Date(isoSafe);
    if (isNaN(d)) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let safety = 0;
    while (d < today && safety++ < 600) {
      if (period === 'weekly')      d.setDate(d.getDate() + 7);
      else if (period === 'yearly') d.setFullYear(d.getFullYear() + 1);
      else                          d.setMonth(d.getMonth() + 1); // monthly default
    }
    return d;
  }
  function buildTickerEntries() {
    const subs = storeGet('subs') || [];
    const out = [];
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    subs.forEach(s => {
      if (!s.renewal) return;
      const next = nextRenewalDate(s.renewal, s.period);
      if (!next) return;
      const days = Math.round((next.getTime() - today) / 86400000);
      // Use the period-local cost for what the user actually pays at renewal,
      // not the monthlyEquivalent — this ticker shows "what's about to hit".
      out.push({
        name: s.name,
        amount: Number(s.amount) || 0,
        days,
        period: s.period
      });
    });
    out.sort((a, b) => a.days - b.days);
    return out;
  }
  let tickerIdx = 0;
  let tickerTimer = null;
  let tickerLastSig = '';   // signature of last-painted entries — skip re-paint if unchanged
  let tickerLastEntries = [];
  function tickerSig(entries) {
    return entries.map(e => e.name + '|' + e.amount + '|' + e.days + '|' + (e.period || '')).join('~');
  }
  function paintTickerActive(wrap, stream, dots, entries) {
    if (tickerIdx >= entries.length) tickerIdx = 0;
    const items = stream.querySelectorAll('.ticker-item');
    const dotEls = dots.querySelectorAll('.ticker-dot');
    items.forEach((el, i) => el.classList.toggle('active', i === tickerIdx));
    dotEls.forEach((el, i) => el.classList.toggle('active', i === tickerIdx));
    const cur = entries[tickerIdx];
    wrap.classList.toggle('urgent', !!(cur && cur.days <= 5));
  }
  function renderTicker() {
    const wrap   = document.getElementById('financeTicker');
    const stream = document.getElementById('tickerStream');
    const dots   = document.getElementById('tickerDots');
    if (!wrap || !stream || !dots) return;
    const entries = buildTickerEntries();
    const sig = tickerSig(entries);
    // Fast path: nothing changed — don't repaint, don't disturb rotation.
    if (sig === tickerLastSig) {
      // Refresh urgent state in case the active item ticked closer (days didn't change but it's nice to keep in sync)
      if (entries.length) paintTickerActive(wrap, stream, dots, entries);
      return;
    }
    tickerLastSig = sig;
    tickerLastEntries = entries;
    if (!entries.length) {
      wrap.classList.add('hidden');
      stream.innerHTML = '';
      dots.innerHTML = '';
      if (tickerTimer) { clearInterval(tickerTimer); tickerTimer = null; }
      return;
    }
    wrap.classList.remove('hidden');
    if (tickerIdx >= entries.length) tickerIdx = 0;

    // Paint the items as overlapping absolute layers; .active is the visible one
    stream.innerHTML = entries.map((e, i) => {
      const daysLabel = e.days < 0
        ? 'en retard de ' + Math.abs(e.days) + ' j'
        : e.days === 0
          ? 'aujourd’hui'
          : e.days === 1
            ? 'demain'
            : 'dans ' + e.days + ' j';
      return '<div class="ticker-item' + (i === tickerIdx ? ' active' : '') + '" data-i="' + i + '">'
        +   '<span class="ticker-item-name">' + escapeHtml(e.name) + '</span>'
        +   '<span class="ticker-item-amt">' + fmtMoney(e.amount) + '</span>'
        +   '<span class="ticker-item-days">' + daysLabel + '</span>'
        + '</div>';
    }).join('');
    dots.innerHTML = entries.map((_, i) =>
      '<span class="ticker-dot' + (i === tickerIdx ? ' active' : '') + '"></span>'
    ).join('');
    paintTickerActive(wrap, stream, dots, entries);

    if (tickerTimer) { clearInterval(tickerTimer); tickerTimer = null; }
    if (entries.length > 1) {
      tickerTimer = setInterval(() => {
        if (!tickerLastEntries.length) return;
        tickerIdx = (tickerIdx + 1) % tickerLastEntries.length;
        const w = document.getElementById('financeTicker');
        const s = document.getElementById('tickerStream');
        const d = document.getElementById('tickerDots');
        if (w && s && d) paintTickerActive(w, s, d, tickerLastEntries);
      }, 5000);
    }
  }
  // Drive the ticker on a 1s heartbeat — bulletproof and avoids any
  // fragile wrapping of renderSubs (which broke the add buttons before).
  // The actual swap is gated by tickerTimer's own 5s interval inside
  // renderTicker; this loop just keeps the data fresh whenever subs change.
  function safeRenderTicker() {
    try { renderTicker(); } catch (e) { console.error('ticker render failed', e); }
  }

  // ============================================================
  // BOOT — load all data from Supabase, then render everything.
  // ============================================================
  const subFromRow = r => ({
      id: r.id, name: r.name, amount: Number(r.amount) || 0, period: r.period || 'monthly',
      renewal: r.renewal || null, entered_amount: r.entered_amount, entered_currency: r.entered_currency || 'CHF',
      fromCat: r.from_cat || null, fromAccount: r.from_account || null,
      autoDeduct: !!r.auto_deduct,
      lastDeductedAt: r.last_deducted_at ? new Date(r.last_deducted_at).getTime() : null
  });

  async function initFinance() {
    const [allAssets, activityRows, historyRows, subs, wishlist, orders] = await Promise.all([
      FinanceData.loadAllAssets().catch(() => ({ bank: [], stocks: [], crypto: [], other: [] })),
      FinanceData.loadActivity().catch(() => []),
      FinanceData.loadHistory().catch(() => []),
      FinanceData.loadSubs().catch(() => []),
      FinanceData.loadWishlist().catch(() => []),
      FinanceData.loadOrders().catch(() => [])
    ]);

    // Assets: keep {id, name, amount} per item
    Object.entries(allAssets).forEach(([cat, rows]) => {
      CACHE['nw:' + cat] = (rows || []).map(r => ({ id: r.id, name: r.name, amount: Number(r.amount) || 0 }));
    });

    // Activity: convert {action, details, date} → {ts, cat, name, delta, kind}
    CACHE['nw:activity'] = (activityRows || []).map(r => ({
      ts: new Date(r.date || r.created_at).getTime(),
      cat: (r.details && r.details.cat) || 'bank',
      name: String((r.details && r.details.name) || ''),
      delta: Number((r.details && r.details.delta) || 0),
      kind: (r.details && r.details.kind) || 'edit'
    })).slice(0, ACTIVITY_MAX);

    // History: convert {date, total} → {t: ms, v: total}
    CACHE['nw:history'] = (historyRows || []).map(r => ({
      t: new Date(r.date + 'T00:00').getTime(),
      v: Number(r.total) || 0
    }));

    // Subs: snake_case → camelCase
    CACHE['subs'] = (subs || []).map(subFromRow);

    // Wishlist: snake_case → camelCase
    CACHE['wishlist'] = (wishlist || []).map(r => ({
      id: r.id, name: r.name, amount: Number(r.amount) || 0, ts: new Date(r.created_at).getTime(),
      entered_amount: r.entered_amount, entered_currency: r.entered_currency || 'CHF'
    }));

    // Orders: snake_case → camelCase
    CACHE['incoming_orders'] = (orders || []).map(r => ({
      id: r.id, name: r.name, amount: Number(r.amount) || 0,
      entered_amount: r.entered_amount, entered_currency: r.entered_currency || 'CHF',
      fromCat: r.from_cat || 'bank', fromAccount: r.from_account || null,
      date: r.date || null, ts: new Date(r.created_at).getTime(),
      deductedAt: r.deducted_at ? new Date(r.deducted_at).getTime() : null,
      pctAtDeduction: r.pct_at_deduction != null ? Number(r.pct_at_deduction) : null,
      deductedFrom: r.deducted_from || null
    }));
  }

  async function refreshCfSavings() {
    const el = document.getElementById('nwCfSavings');
    if (!el) return;
    try {
      const now = new Date();
      const snap = await CfData.loadMonthlySnapshot(now.getMonth() + 1, now.getFullYear());
      if (!snap || snap.total_income == null) { el.textContent = ''; return; }
      const net = Number(snap.net_savings) || 0;
      const sign = net >= 0 ? '+' : '−';
      const color = net >= 0 ? 'var(--success)' : 'var(--danger)';
      const mons = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
      el.style.color = color;
      el.textContent = sign + ' ' + cfFmt(Math.abs(net)) + ' cash flow ' + mons[now.getMonth()];
    } catch { el.textContent = ''; }
  }

  await initFinance();
  renderAllNetWorth();
  refreshCfSavings();
  renderSubs();
  renderWishlist();
  renderOrders();
  updateOrdPreview();
  safeRenderTicker();
  setInterval(safeRenderTicker, 1500);
  loadExchangeRates();

  // ============================================================
  // FINANCE TOP TABS
  // ============================================================
  const _shell = document.querySelector('.shell');
  const _bottomTabs = document.getElementById('bottomTabs');

  function switchFinTab(name, animate = false) {
    localStorage.setItem('finance_fin_tab', name);
    document.querySelectorAll('.fin-tab').forEach(t => t.classList.toggle('active', t.dataset.fin === name));
    document.querySelectorAll('[data-fin-panel]').forEach(p => {
      if (p.dataset.finPanel === name) {
        p.removeAttribute('hidden');
        if (animate) { p.classList.remove('tab-slide-in'); void p.offsetWidth; p.classList.add('tab-slide-in'); }
      } else {
        p.setAttribute('hidden', '');
        p.classList.remove('tab-slide-in');
      }
    });
    const onOverview = name === 'overview';
    _bottomTabs.style.display = onOverview ? '' : 'none';
    _shell.classList.toggle('no-bot-tabs', !onOverview);
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (name === 'cashflow' && !_cfInited) { _cfInited = true; initCashFlow(); }
    if (name === 'advisor'  && !_advInited) { _advInited = true; initAdvisor(); }
  }
  document.querySelectorAll('.fin-tab').forEach(btn => btn.addEventListener('click', () => {
    window.haptic && window.haptic('light');
    switchFinTab(btn.dataset.fin, true);
  }));
  const _savedFinTab = localStorage.getItem('finance_fin_tab');
  switchFinTab(_savedFinTab && ['overview','cashflow','advisor'].includes(_savedFinTab) ? _savedFinTab : 'overview');

  // ============================================================
  // HELPERS
  // ============================================================
  const MONTHS_FR = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  const CAT_ICONS = {
    salary:'💰', scholarship:'🎓', freelance:'💻', dividends:'📈', other_income:'➕',
    housing:'🏠', transport:'🚗', food:'🍽️', leisure:'🎮', education:'📚',
    health:'❤️', subscriptions:'📋', other_expense:'📦'
  };
  const CAT_LABELS_FR = {
    salary:'Salaire', scholarship:'Bourse', freelance:'Freelance', dividends:'Dividendes', other_income:'Autres revenus',
    housing:'Logement', transport:'Transport', food:'Alimentation', leisure:'Loisirs',
    education:'Éducation', health:'Santé', subscriptions:'Abonnements', other_expense:'Autres dépenses'
  };
  const INCOME_CATS  = ['salary','scholarship','freelance','dividends','other_income'];
  const EXPENSE_CATS = ['housing','transport','food','leisure','education','health','subscriptions','other_expense'];

  function cfFmt(n) {
    const ccy = localStorage.getItem('nw_currency') ? JSON.parse(localStorage.getItem('nw_currency')) : 'CHF';
    const rate = exchangeRates[ccy] || 1;
    const num = (Number(n) || 0) * rate;
    return (ccy || 'CHF') + ' ' + num.toLocaleString('fr-CH', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }
  function cfFmtEntry(e) {
    if (e.entered_currency && e.entered_amount != null) return e.entered_currency + ' ' + Number(e.entered_amount).toLocaleString('fr-CH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    return cfFmt(e.amount);
  }
  function esc2(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  // ============================================================
  // CASH FLOW
  // ============================================================
  let _cfInited = false;
  const _cfNow = new Date();
  let _cfMonth = _cfNow.getMonth() + 1;
  let _cfYear  = _cfNow.getFullYear();
  let _cfEntries = [];
  let _cfSnapshot = null;
  let _cfPrevSnapshot = null;

  const CF_CCYS = ['CHF','EUR','USD','CAD','GBP','DZD'];
  function _cfCcySync() {
    const ccy = localStorage.getItem('nw_currency') ? JSON.parse(localStorage.getItem('nw_currency')) : 'CHF';
    const btn = document.getElementById('cfCcyBtn');
    if (btn) btn.textContent = ccy;
    if (currencyEl && currencyEl.value !== ccy) currencyEl.value = ccy;
  }

  async function initCashFlow() {
    document.getElementById('cfPrevMonth').addEventListener('click', () => { _cfMonth--; if (_cfMonth < 1) { _cfMonth = 12; _cfYear--; } loadCashFlow(); });
    document.getElementById('cfNextMonth').addEventListener('click', () => { _cfMonth++; if (_cfMonth > 12) { _cfMonth = 1; _cfYear++; } loadCashFlow(); });
    const cfCcyBtn = document.getElementById('cfCcyBtn');
    _cfCcySync();
    cfCcyBtn.addEventListener('click', () => {
      const cur = localStorage.getItem('nw_currency') ? JSON.parse(localStorage.getItem('nw_currency')) : 'CHF';
      const next = CF_CCYS[(CF_CCYS.indexOf(cur) + 1) % CF_CCYS.length];
      localStorage.setItem('nw_currency', JSON.stringify(next));
      _cfCcySync();
      renderCfAll();
      refreshCfSavings();
      window.haptic && window.haptic('light');
    });
    document.getElementById('cfAddIncomeBtn').addEventListener('click',  () => openCfModal('income'));
    document.getElementById('cfAddExpenseBtn').addEventListener('click', () => openCfModal('expense'));
    CfData.subscribeCashFlow(() => loadCashFlow());
    await loadCashFlow();
  }

  async function loadCashFlow() {
    document.getElementById('cfMonthLabel').textContent = MONTHS_FR[_cfMonth - 1] + ' ' + _cfYear;
    _cfEntries = await CfData.loadEntries(_cfMonth, _cfYear);
    const prevM = _cfMonth === 1 ? 12 : _cfMonth - 1;
    const prevY = _cfMonth === 1 ? _cfYear - 1 : _cfYear;
    [_cfSnapshot, _cfPrevSnapshot] = await Promise.all([
      CfData.computeMonthlySnapshot(_cfMonth, _cfYear),
      CfData.loadMonthlySnapshot(prevM, prevY),
    ]);
    renderCfAll();
  }

  function renderCfAll() {
    renderCfIncome();
    renderCfExpenses();
    renderCfKpis();
    renderCfDonut();
    renderCfBar();
    renderCfTopCats();
  }

  function renderCfIncome() {
    const income = _cfEntries.filter(e => e.direction === 'income');
    const total  = income.reduce((s, e) => s + Number(e.amount), 0);
    document.getElementById('cfIncomeTotal').textContent = cfFmt(total);
    const el = document.getElementById('cfIncomeList');
    if (!income.length) { el.innerHTML = '<div style="color:var(--text-tertiary);font-size:12px;padding:8px 0">Aucun revenu ce mois</div>'; return; }
    el.innerHTML = income.map(e => `
      <div class="cf-entry-row">
        <span class="cf-entry-icon">${CAT_ICONS[e.category] || '💰'}</span>
        <span class="cf-entry-name" title="${esc2(e.notes||'')}">
          ${esc2(e.name)}
          <span style="font-size:12px;color:var(--text-tertiary);margin-left:6px">${CAT_LABELS_FR[e.category] || e.category}</span>
        </span>
        ${e.is_recurring ? '<span class="cf-entry-recur">récurrent</span>' : ''}
        <span class="cf-entry-amt">${cfFmtEntry(e)}</span>
        <div class="cf-entry-btns">
          <button class="cf-entry-btn" data-id="${e.id}" data-dir="income" data-action="edit">✏️</button>
          <button class="cf-entry-btn" data-id="${e.id}" data-action="del">🗑</button>
        </div>
      </div>`).join('');
    el.querySelectorAll('[data-action="edit"]').forEach(b => b.addEventListener('click', () => { const e = _cfEntries.find(x => x.id === b.dataset.id); if (e) openCfModal(e.direction, e); }));
    el.querySelectorAll('[data-action="del"]').forEach(b => b.addEventListener('click', () => deleteCfEntry(b.dataset.id)));
  }

  function renderCfExpenses() {
    const expenses = _cfEntries.filter(e => e.direction === 'expense');
    const total    = expenses.reduce((s, e) => s + Number(e.amount), 0);
    document.getElementById('cfExpenseTotal').textContent = cfFmt(total);
    const byCategory = {};
    for (const e of expenses) {
      if (!byCategory[e.category]) byCategory[e.category] = [];
      byCategory[e.category].push(e);
    }
    const el = document.getElementById('cfExpenseList');
    if (!expenses.length) { el.innerHTML = '<div style="color:var(--text-tertiary);font-size:12px;padding:8px 0">Aucune dépense ce mois</div>'; return; }
    el.innerHTML = EXPENSE_CATS.filter(c => byCategory[c]).map(cat => {
      const rows = byCategory[cat];
      const catTotal = rows.reduce((s, e) => s + Number(e.amount), 0);
      return `<div class="cf-cat-group open" data-cat="${cat}">
        <div class="cf-cat-head">
          <span class="cf-cat-icon">${CAT_ICONS[cat] || '📦'}</span>
          <span class="cf-cat-name">${CAT_LABELS_FR[cat] || cat}</span>
          <span class="cf-cat-total">${cfFmt(catTotal)}</span>
          <span class="cf-cat-chevron">›</span>
        </div>
        <div class="cf-cat-entries">
          ${rows.map(e => `
          <div class="cf-entry-row">
            <span class="cf-entry-name" title="${esc2(e.notes||'')}">${esc2(e.name)}${e.is_recurring ? ' <span style="font-size:12px;color:var(--text-tertiary)">(récurrent)</span>' : ''}</span>
            <span class="cf-entry-amt">${cfFmtEntry(e)}</span>
            <div class="cf-entry-btns">
              <button class="cf-entry-btn" data-id="${e.id}" data-dir="expense" data-action="edit">✏️</button>
              <button class="cf-entry-btn" data-id="${e.id}" data-action="del">🗑</button>
            </div>
          </div>`).join('')}
        </div>
      </div>`;
    }).join('');
    el.querySelectorAll('.cf-cat-head').forEach(h => h.addEventListener('click', () => h.closest('.cf-cat-group').classList.toggle('open')));
    el.querySelectorAll('[data-action="edit"]').forEach(b => b.addEventListener('click', () => { const e = _cfEntries.find(x => x.id === b.dataset.id); if (e) openCfModal(e.direction, e); }));
    el.querySelectorAll('[data-action="del"]').forEach(b => b.addEventListener('click', () => deleteCfEntry(b.dataset.id)));
  }

  function renderCfKpis() {
    const s = _cfSnapshot || {};
    const p = _cfPrevSnapshot;
    const setKpi = (id, val, deltaId, deltaVal, fmtFn) => {
      document.getElementById(id).textContent = fmtFn ? fmtFn(val) : val;
      if (deltaId && p) {
        const d = deltaVal;
        const el = document.getElementById(deltaId);
        el.textContent = (d >= 0 ? '▲ ' : '▼ ') + (fmtFn ? fmtFn(Math.abs(d)) : Math.abs(d).toFixed(1) + '%') + ' vs mois préc.';
        el.className = 'cf-kpi-delta ' + (d >= 0 ? 'pos' : 'neg');
      }
    };
    setKpi('cfKpiIncome',   Number(s.total_income   || 0), 'cfKpiIncomeDelta',   p ? Number(s.total_income)   - Number(p.total_income)   : null, cfFmt);
    setKpi('cfKpiExpenses', Number(s.total_expenses || 0), 'cfKpiExpensesDelta', p ? Number(s.total_expenses) - Number(p.total_expenses) : null, cfFmt);
    setKpi('cfKpiSavings',  Number(s.net_savings    || 0), 'cfKpiSavingsDelta',  p ? Number(s.net_savings)    - Number(p.net_savings)    : null, cfFmt);
    const rate = Number(s.savings_rate || 0);
    const rateEl = document.getElementById('cfKpiRate');
    rateEl.textContent = Math.round(rate) + '%';
    rateEl.style.color = rate >= 20 ? 'var(--success)' : rate >= 10 ? 'var(--warning)' : 'var(--danger)';
    if (p) {
      const rd = rate - Number(p.savings_rate || 0);
      const rdEl = document.getElementById('cfKpiRateDelta');
      rdEl.textContent = (rd >= 0 ? '▲ ' : '▼ ') + Math.abs(rd).toFixed(1) + '% vs mois préc.';
      rdEl.className = 'cf-kpi-delta ' + (rd >= 0 ? 'pos' : 'neg');
    }
  }

  function renderCfDonut() {
    const expenses = _cfEntries.filter(e => e.direction === 'expense');
    const breakdown = CfData.computeCategoryBreakdown(expenses);
    const svg = document.getElementById('cfDonutSvg');
    const legend = document.getElementById('cfDonutLegend');
    const total = Object.values(breakdown).reduce((s, v) => s + v, 0);
    if (!total) { svg.innerHTML = ''; legend.innerHTML = '<div style="color:var(--text-tertiary);font-size:12px;padding-top:4px">Aucune dépense</div>'; return; }
    const PALETTE = ['#6B93FF','#3DD0FF','#ffffff','#6B93FF','#FF8A6E','#FF8A6E','#E07658','#80CBC4'];
    const cats = Object.entries(breakdown).sort((a,b) => b[1]-a[1]);
    let angle = -90;
    const cx = 60, cy = 60, r = 48, rIn = 30;
    let paths = '', legendHtml = '';
    cats.forEach(([cat, val], i) => {
      const sweep = (val / total) * 360;
      const a1 = angle * Math.PI / 180;
      const a2 = (angle + sweep) * Math.PI / 180;
      const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
      const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
      const xi1 = cx + rIn * Math.cos(a1), yi1 = cy + rIn * Math.sin(a1);
      const xi2 = cx + rIn * Math.cos(a2), yi2 = cy + rIn * Math.sin(a2);
      const large = sweep > 180 ? 1 : 0;
      const color = PALETTE[i % PALETTE.length];
      const pct = Math.round(val / total * 100);
      paths += `<path d="M${x1.toFixed(2)},${y1.toFixed(2)} A${r},${r} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${xi2.toFixed(2)},${yi2.toFixed(2)} A${rIn},${rIn} 0 ${large} 0 ${xi1.toFixed(2)},${yi1.toFixed(2)} Z" fill="${color}" opacity="0.92" stroke="var(--bg-card)" stroke-width="1"/>`;
      legendHtml += `<div style="display:flex;align-items:center;gap:6px;margin-bottom:6px"><span style="width:8px;height:8px;border-radius:2px;background:${color};flex-shrink:0"></span><span style="flex:1;font-size:12px;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${CAT_LABELS_FR[cat]||cat}</span><span style="font-family:var(--font-mono);font-size:12px;color:var(--text-tertiary);flex-shrink:0">${pct}%</span></div>`;
      angle += sweep;
    });
    // Center label: total amount
    const totalFmt = cfFmt(total);
    const parts = totalFmt.split(' ');
    const ccy = parts[0], amt = parts.slice(1).join(' ');
    paths += `<text x="60" y="55" text-anchor="middle" font-size="7.5" fill="rgba(255,255,255,0.4)" font-family="var(--font-mono,monospace)" letter-spacing="0.06em">${ccy}</text>`;
    paths += `<text x="60" y="67" text-anchor="middle" font-size="13" font-weight="700" fill="rgba(255,255,255,0.88)" font-family="inherit">${amt}</text>`;
    svg.innerHTML = paths;
    legend.innerHTML = legendHtml;
  }

  async function renderCfBar() {
    const history = await CfData.loadSnapshotHistory(6);
    const svg = document.getElementById('cfBarSvg');
    const W = 260, H = 150, PAD_T = 12, PAD_B = 22, BAR_W = 18, GAP = 3;
    const chartH = H - PAD_T - PAD_B;
    const maxVal = Math.max(...history.map(s => Math.max(Number(s.total_income||0), Number(s.total_expenses||0))), 1);
    const scaleY = (v) => PAD_T + chartH - (v / maxVal) * chartH;
    const slotW = W / (history.length || 1);
    let defs = `<defs>
      <linearGradient id="cfIncGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3DD0FF"/><stop offset="100%" stop-color="#3DD0FF" stop-opacity="0.45"/></linearGradient>
      <linearGradient id="cfExpGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FF8A6E"/><stop offset="100%" stop-color="#FF8A6E" stop-opacity="0.45"/></linearGradient>
    </defs>`;
    let rects = '', lines = '';
    history.forEach((s, i) => {
      const x = i * slotW + slotW / 2;
      const inc = Number(s.total_income || 0);
      const exp = Number(s.total_expenses || 0);
      const incH = (inc / maxVal) * chartH;
      const expH = (exp / maxVal) * chartH;
      const yInc = scaleY(inc);
      const yExp = scaleY(exp);
      rects += `<rect x="${(x - BAR_W - GAP/2).toFixed(1)}" y="${yInc.toFixed(1)}" width="${BAR_W}" height="${incH.toFixed(1)}" rx="4" fill="url(#cfIncGrad)"/>`;
      rects += `<rect x="${(x + GAP/2).toFixed(1)}" y="${yExp.toFixed(1)}" width="${BAR_W}" height="${expH.toFixed(1)}" rx="4" fill="url(#cfExpGrad)"/>`;
      const label = MONTHS_FR[s.month - 1].slice(0, 3);
      rects += `<text x="${x.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="8" fill="rgba(255,255,255,0.3)" font-family="var(--font-mono,monospace)">${label}</text>`;
    });
    // Savings dots + line
    const savPts = history.map((s, i) => {
      const x = i * slotW + slotW / 2;
      const net = Math.max(Number(s.net_savings || 0), 0);
      return { x, y: scaleY(net) };
    });
    if (savPts.length > 1) {
      const pStr = savPts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      lines += `<polyline points="${pStr}" fill="none" stroke="#6B93FF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>`;
      savPts.forEach(p => { lines += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.5" fill="#6B93FF" opacity="0.95"/>`; });
    }
    svg.innerHTML = defs + rects + lines;
  }

  function renderCfTopCats() {
    const expenses = _cfEntries.filter(e => e.direction === 'expense');
    const breakdown = CfData.computeCategoryBreakdown(expenses);
    const top = CfData.computeTopCategories(breakdown, 5);
    const el = document.getElementById('cfTopCats');
    if (!top.length) { el.innerHTML = '<div style="color:var(--text-tertiary);font-size:12px;padding:4px 0">Aucune dépense ce mois</div>'; return; }
    const totalExp = top.reduce((s, t) => s + t.total, 0);
    const max = top[0].total;
    el.innerHTML = top.map(t => {
      const pct = Math.round(t.total / totalExp * 100);
      const barPct = Math.round(t.total / max * 100);
      return `<div class="cf-topcat-row">
        <span class="cf-topcat-name">${CAT_ICONS[t.category]||'📦'} ${CAT_LABELS_FR[t.category]||t.category}</span>
        <div class="cf-topcat-bar-wrap"><div class="cf-topcat-bar" style="width:${barPct}%"></div></div>
        <span class="cf-topcat-pct">${pct}%</span>
        <span class="cf-topcat-amt">${cfFmt(t.total)}</span>
      </div>`;
    }).join('');
  }

  // ── Entry modal ────────────────────────────────────────────────────────────
  let _cfEditId = null;
  function openCfModal(direction, entry = null) {
    _cfEditId = entry ? entry.id : null;
    const isEdit = !!entry;
    const cats = direction === 'income' ? INCOME_CATS : EXPENSE_CATS;
    const defaultCcy = entry?.entered_currency || (localStorage.getItem('nw_currency') ? JSON.parse(localStorage.getItem('nw_currency')) : 'CHF');
    const displayAmount = entry ? (entry.entered_amount != null ? entry.entered_amount : entry.amount) : '';
    const CCYS = ['CHF','EUR','USD','CAD','GBP','DZD'];
    const ov = document.createElement('div');
    ov.className = 'cf-modal-overlay';
    ov.innerHTML = `
      <div class="cf-modal">
        <div class="cf-modal-title">${isEdit ? 'Modifier' : 'Ajouter'} ${direction === 'income' ? 'un revenu' : 'une dépense'}</div>
        <div class="cf-modal-field">
          <div class="cf-modal-label">Nom</div>
          <input class="cf-modal-input" id="cfMName" type="text" placeholder="ex. Salaire principal" value="${esc2(entry?.name||'')}">
        </div>
        <div class="cf-modal-row">
          <div class="cf-modal-field" style="flex:3">
            <div class="cf-modal-label">Montant</div>
            <input class="cf-modal-input" id="cfMAmount" type="number" step="0.01" placeholder="0.00" value="${displayAmount}">
          </div>
          <div class="cf-modal-field" style="flex:2">
            <div class="cf-modal-label">Devise</div>
            <select class="cf-modal-input" id="cfMCcy">
              ${CCYS.map(c => `<option value="${c}" ${c===defaultCcy?'selected':''}>${c}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="cf-modal-field">
          <div class="cf-modal-label">Catégorie</div>
          <select class="cf-modal-input" id="cfMCat">
            ${cats.map(c => `<option value="${c}" ${entry?.category===c?'selected':''}>${CAT_ICONS[c]} ${CAT_LABELS_FR[c]}</option>`).join('')}
          </select>
        </div>
        <div class="cf-modal-field">
          <label class="cf-recur-toggle">
            <input type="checkbox" id="cfMRecur" ${entry?.is_recurring?'checked':''}>
            <span style="font-size:13px;color:var(--text-secondary)">Récurrent (se répète chaque mois)</span>
          </label>
        </div>
        <div class="cf-modal-field">
          <div class="cf-modal-label">Notes (optionnel)</div>
          <input class="cf-modal-input" id="cfMNotes" type="text" placeholder="Note optionnelle…" value="${esc2(entry?.notes||'')}">
        </div>
        <div class="cf-modal-actions">
          ${isEdit ? '<button class="cf-modal-delete" id="cfMDel">Supprimer</button>' : ''}
          <button class="cf-modal-cancel" id="cfMCancel">Annuler</button>
          <button class="cf-modal-save" id="cfMSave">Enregistrer</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    document.getElementById('cfMCancel').addEventListener('click', () => ov.remove());
    ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
    if (isEdit) {
      document.getElementById('cfMDel').addEventListener('click', async () => { await deleteCfEntry(entry.id); ov.remove(); });
    }
    document.getElementById('cfMSave').addEventListener('click', async () => {
      const name   = document.getElementById('cfMName').value.trim();
      const enteredAmt = parseFloat(document.getElementById('cfMAmount').value);
      const ccy = document.getElementById('cfMCcy').value;
      const category = document.getElementById('cfMCat').value;
      const is_recurring = document.getElementById('cfMRecur').checked;
      const notes  = document.getElementById('cfMNotes').value.trim();
      if (!name || isNaN(enteredAmt) || enteredAmt <= 0) return;
      const rate = exchangeRates[ccy] || 1;
      const amountChf = Math.round((enteredAmt / rate) * 100) / 100;
      const fields = { name, amount: amountChf, entered_amount: enteredAmt, entered_currency: ccy, category, direction, is_recurring, notes: notes || null, month: _cfMonth, year: _cfYear };
      if (isEdit) await CfData.updateEntry(entry.id, fields);
      else        await CfData.addEntry(fields);
      ov.remove();
      await loadCashFlow();
    });
    setTimeout(() => document.getElementById('cfMName').focus(), 50);
  }

  async function deleteCfEntry(id) {
    await CfData.deleteEntry(id);
    await loadCashFlow();
  }

  // ============================================================
  // FINANCIAL ADVISOR
  // ============================================================
  let _advInited = false;
  let _advMonth = _cfNow.getMonth() + 1;
  let _advYear  = _cfNow.getFullYear();

  function initAdvisor() {
    document.getElementById('advAnalyzeBtn').addEventListener('click', runAnalysis);
    document.getElementById('advHistorySummary').addEventListener('click', toggleAdvHistory);
    loadStoredAdvice();
  }

  async function loadStoredAdvice() {
    const stored = await Advisor.loadAdvice(_advMonth, _advYear);
    if (stored) {
      renderAdvScore(stored.health_score, stored.created_at);
      renderAdvInsights(stored.insights || []);
      renderAdvActions(stored.actions || []);
      document.getElementById('advEmpty').hidden = true;
    }
    const history = await Advisor.loadAdviceHistory();
    renderAdvHistory(history);
  }

  async function runAnalysis() {
    const btn = document.getElementById('advAnalyzeBtn');
    btn.disabled = true; btn.textContent = 'Analyse en cours…';
    try {
      const [entries, snapshot, subs] = await Promise.all([
        CfData.loadEntries(_advMonth, _advYear),
        CfData.computeMonthlySnapshot(_advMonth, _advYear),
        Promise.resolve(storeGet('subs') || []),
      ]);
      const prevM = _advMonth === 1 ? 12 : _advMonth - 1;
      const prevY = _advMonth === 1 ? _advYear - 1 : _advYear;
      const prevSnapshot = await CfData.loadMonthlySnapshot(prevM, prevY);
      const analysis = Advisor.analyzeMonth(entries, snapshot, prevSnapshot, subs);
      await Advisor.saveAdvice(_advMonth, _advYear, analysis);
      renderAdvScore(analysis.healthScore, new Date().toISOString());
      renderAdvInsights(analysis.insights);
      renderAdvActions(analysis.actions);
      document.getElementById('advEmpty').hidden = true;
      const history = await Advisor.loadAdviceHistory();
      renderAdvHistory(history);
    } catch (e) { console.error('Advisor error:', e); }
    btn.disabled = false; btn.textContent = 'Analyser ce mois';
  }

  function renderAdvScore(score, dateStr) {
    const scoreNum = document.getElementById('advScoreNum');
    const scoreLabel = document.getElementById('advScoreLabel');
    const scoreDate  = document.getElementById('advScoreDate');
    scoreNum.textContent = score ?? '—';
    let label = '—', color = 'var(--text-tertiary)';
    if (score >= 80)      { label = 'Excellent';     color = 'var(--success)'; }
    else if (score >= 60) { label = 'Bon';           color = 'var(--accent-gold)'; }
    else if (score >= 40) { label = 'À améliorer';   color = 'var(--warning)'; }
    else if (score != null) { label = 'Attention';   color = 'var(--danger)'; }
    scoreLabel.textContent = label;
    scoreLabel.style.color = color;
    scoreNum.style.color   = color;
    if (dateStr) scoreDate.textContent = 'Analysé le ' + new Date(dateStr).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
    renderAdvGauge(score, color);
  }

  function renderAdvGauge(score, color) {
    const track = document.getElementById('advGaugeTrack');
    const fill  = document.getElementById('advGaugeFill');
    // Semi-circle: cx=80, cy=90, r=65, from 180° to 0°
    const cx = 80, cy = 88, r = 65;
    const arcPath = (a1Deg, a2Deg) => {
      const a1 = a1Deg * Math.PI / 180, a2 = a2Deg * Math.PI / 180;
      const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
      const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
      return `M${x1},${y1} A${r},${r} 0 0 1 ${x2},${y2}`;
    };
    track.setAttribute('d', arcPath(180, 0));
    track.setAttribute('stroke', 'rgba(255,255,255,0.08)');
    if (score != null) {
      const endAngle = 180 - (score / 100) * 180;
      fill.setAttribute('d', arcPath(180, endAngle));
      fill.setAttribute('stroke', color);
    } else {
      fill.setAttribute('d', '');
    }
  }

  const INSIGHT_ICONS = { alert: '🚨', warning: '⚠️', positive: '✅', tip: '💡' };
  function renderAdvInsights(insights) {
    const wrap = document.getElementById('advInsightsWrap');
    const list = document.getElementById('advInsightsList');
    if (!insights.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    list.innerHTML = insights.map(ins => {
      const delta = ins.delta != null ? `<span class="adv-insight-delta ${ins.delta > 0 ? (ins.type==='positive'?'pos':'neg') : 'pos'}">${ins.delta > 0 ? '▲' : '▼'} ${Math.abs(ins.delta)}${Math.abs(ins.delta) > 10 ? '%' : ''}</span>` : '';
      return `<div class="adv-insight-card">
        <div class="adv-insight-icon">${INSIGHT_ICONS[ins.type] || '•'}</div>
        <div class="adv-insight-body">
          <div class="adv-insight-meta">
            <span class="adv-insight-cat">${CAT_LABELS_FR[ins.category] || ins.category}</span>
            ${delta}
          </div>
          <div class="adv-insight-msg">${esc2(ins.message)}</div>
        </div>
      </div>`;
    }).join('');
  }

  function renderAdvActions(actions) {
    const wrap = document.getElementById('advActionsWrap');
    const list = document.getElementById('advActionsList');
    const totalEl = document.getElementById('advSavingsTotal');
    if (!actions.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    list.innerHTML = actions.map(a => `
      <div class="adv-action-row">
        <span class="adv-action-prio ${a.priority}">${a.priority === 'high' ? 'Haute' : a.priority === 'medium' ? 'Moyenne' : 'Basse'}</span>
        <span class="adv-action-msg">${esc2(a.message)}</span>
        ${a.potential_savings ? `<span class="adv-action-savings">−${cfFmt(a.potential_savings)}/mo</span>` : ''}
      </div>`).join('');
    const total = actions.reduce((s, a) => s + (a.potential_savings || 0), 0);
    if (total > 0) {
      totalEl.textContent = `Économies potentielles : ${cfFmt(total)}/mois`;
      totalEl.hidden = false;
    }
  }

  function renderAdvHistory(history) {
    const list = document.getElementById('advHistoryList');
    if (!history.length) { list.innerHTML = '<div class="adv-empty">Aucune analyse précédente</div>'; list.hidden = false; return; }
    list.innerHTML = history.map(h => {
      let color = 'var(--text-tertiary)';
      if (h.health_score >= 80) color = 'var(--success)';
      else if (h.health_score >= 60) color = 'var(--accent-gold)';
      else if (h.health_score >= 40) color = 'var(--warning)';
      else color = 'var(--danger)';
      return `<div class="adv-history-row">
        <span class="adv-history-month">${MONTHS_FR[h.month-1]} ${h.year}</span>
        <span class="adv-history-score" style="color:${color}">${h.health_score ?? '—'}</span>
      </div>`;
    }).join('');
  }

  function toggleAdvHistory() {
    const list = document.getElementById('advHistoryList');
    const summary = document.getElementById('advHistorySummary');
    list.hidden = !list.hidden;
    summary.textContent = list.hidden ? '▸ Voir les analyses précédentes' : '▾ Masquer les analyses précédentes';
  }

  // ── Accordion behavior for bottom sections ──
  function _initFinAcc(triggerId, bodyId, key, defaultOpen) {
    const trigger = document.getElementById(triggerId);
    const body    = document.getElementById(bodyId);
    if (!trigger || !body) return;
    const chevron = trigger.querySelector('.fin-acc-chevron');
    const stored  = localStorage.getItem('fin-acc-' + key);
    const open    = stored !== null ? stored === '1' : defaultOpen;
    if (open) { body.classList.add('open'); if (chevron) chevron.classList.add('open'); }
    trigger.addEventListener('click', () => {
      window.haptic && window.haptic('selection');
      const isOpen = body.classList.toggle('open');
      if (chevron) chevron.classList.toggle('open', isOpen);
      localStorage.setItem('fin-acc-' + key, isOpen ? '1' : '0');
    });
  }
  _initFinAcc('nwActivityToggle', 'nwActivityBody',   'nwActivity', false);
  _initFinAcc('nwSubBankToggle',  'nwSubBankBody',    'nwBank',     false);
  _initFinAcc('nwSubStocksToggle','nwSubStocksBody',  'nwStocks',   false);
  _initFinAcc('nwSubCryptoToggle','nwSubCryptoBody',  'nwCrypto',   false);
  _initFinAcc('nwSubOtherToggle', 'nwSubOtherBody',   'nwOther',    false);
  _initFinAcc('subsFormToggle',   'subsFormBody',      'subsForm',   false);
  _initFinAcc('ordFormToggle',    'ordFormBody',       'ordForm',    false);
  _initFinAcc('wishFormToggle',   'wishFormBody',      'wishForm',   false);

  // ============================================================
  // IMPORT D'UN RELEVÉ PDF — module chargé seulement à l'ouverture
  // ============================================================
  const apresImport = async mois => {
    if (mois) { _cfYear = +mois.slice(0, 4); _cfMonth = +mois.slice(5); }
    CACHE['subs'] = (await FinanceData.loadSubs()).map(subFromRow);
    renderSubs();
    renderAllNetWorth();
    if (_cfInited) await loadCashFlow();
    refreshCfSavings();
  };
  document.querySelectorAll('[data-releve]').forEach(b => b.addEventListener('click', async () => {
    window.haptic && window.haptic('light');
    if (!ratesOk) await loadExchangeRates();
    const { ouvrirReleve } = await import('../releve-ui.js');
    ouvrirReleve({
      taux: ratesOk ? exchangeRates : null,
      onDone: apresImport,
    });
  }));
  // Totaux en CSV : même fenêtre et même base que Bilan › Données
  document.querySelector('[data-import-argent]').addEventListener('click', async () => {
    window.haptic && window.haptic('light');
    (await import('../import-ui.js')).ouvrirImport(apresImport, { seul: 'argent' });
  });
