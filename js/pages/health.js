// health.html — script de la page (extrait du HTML)
import { requireAuth } from '../auth.js';
import { initUserMenu } from '../user-menu.js';
import * as StackData from '../stack-data.js';
import * as WaterData from '../water-data.js';
import * as NutData from '../nutrition-data.js';
import * as TZ from '../tz.js';
import { countUp } from '../ios-ui.js';

await requireAuth();
initUserMenu();

// ── TAB SYSTEM ────────────────────────────────────────────────
let _waterInited = false;
let _nutInited = false;
let _wkInited = false;

function switchTab(name, animate) {
  localStorage.setItem('intake:active_tab', name);
  document.querySelectorAll('.intake-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('[data-tab-panel]').forEach(p => {
    p.hidden = p.dataset.tabPanel !== name;
    if (!p.hidden && animate) {
      p.classList.remove('tab-slide-in');
      void p.offsetWidth;
      p.classList.add('tab-slide-in');
    }
  });
  if (name === 'water' && !_waterInited) { _waterInited = true; initWaterTab().catch(console.error); }
  if (name === 'nutrition' && !_nutInited) { _nutInited = true; initNutritionTab().catch(console.error); }
  if (name === 'semaine') { if (!_wkInited) { _wkInited = true; } initWeekTab().catch(console.error); }
}
document.querySelectorAll('.intake-tab').forEach(btn => btn.addEventListener('click', () => {
  window.haptic && window.haptic('light');
  switchTab(btn.dataset.tab, true);
}));

// ════════════════════════════════════════════════════════════
// STACK TAB
// ════════════════════════════════════════════════════════════

function getActiveDate() {
  // Fuseau America/Toronto — la journée « stack » bascule à 6 h
  const today = TZ.todayStr();
  return TZ.nowParts().hour < 6 ? TZ.addDays(today, -1) : today;
}

const STACK_DEFAULTS = [
  { id:'m1', name:'XXXXX - Supplement of choice', dose:'', intake_window:'morning', note:'how much MG, meal times, any data below', tag:null,          ordered:true  },
  { id:'m2', name:'XXXXX - Supplement of choice', dose:'', intake_window:'morning', note:'how much MG, meal times, any data below', tag:'stack',        ordered:true  },
  { id:'m3', name:'XXXXX - Supplement of choice', dose:'', intake_window:'morning', note:'how much MG, meal times, any data below', tag:null,          ordered:true  },
  { id:'l1', name:'XXXXX - Supplement of choice', dose:'', intake_window:'lunch',   note:'how much MG, meal times, any data below', tag:null,          ordered:true  },
  { id:'l2', name:'XXXXX - Supplement of choice', dose:'', intake_window:'lunch',   note:'how much MG, meal times, any data below', tag:null,          ordered:true  },
  { id:'e1', name:'XXXXX - Supplement of choice', dose:'', intake_window:'evening', note:'how much MG, meal times, any data below', tag:null,          ordered:true  },
  { id:'e2', name:'XXXXX - Supplement of choice', dose:'', intake_window:'evening', note:'how much MG, meal times, any data below', tag:'not-ordered', ordered:false },
  { id:'e3', name:'XXXXX - Supplement of choice', dose:'', intake_window:'evening', note:'how much MG, meal times, any data below', tag:null,          ordered:true  },
];

const STACK_WINDOWS = [
  { key:'morning', icon:'🌅', title:'Matin', time:'7 h à 10 h',         cutoffHour:10   },
  { key:'lunch',   icon:'🍽️', title:'Midi',   time:'12 h à 14 h',         cutoffHour:14   },
  { key:'evening', icon:'🌙', title:'Soir', time:'21 h à 23 h',         cutoffHour:23   },
  { key:'anytime', icon:'⏱️', title:'À tout moment', time:'', cutoffHour:null },
];

const SUPPLEMENT_DB = [
  { name:'Creatine monohydrate',   dose:'5g',           intake_window:'anytime',  note:'Daily — consistency matters more than timing',      icon:'🏋️', aliases:['creatine']                    },
  { name:'Beta-alanine',           dose:'2–5g',         intake_window:'morning',  note:'Pre-workout — split doses to avoid tingles',        icon:'🏋️', aliases:['beta alanine']               },
  { name:'L-citrulline',           dose:'6–8g',         intake_window:'morning',  note:'~30 min pre-workout for pump',                      icon:'🏋️', aliases:['citrulline']                  },
  { name:'BCAAs',                  dose:'5–10g',        intake_window:'anytime',  note:'Around workout window',                             icon:'🏋️', aliases:['bcaa']                        },
  { name:'Whey protein',           dose:'25–40g',       intake_window:'anytime',  note:'Post-workout or to hit daily target',               icon:'🥤', aliases:['whey']                        },
  { name:'Casein protein',         dose:'25–40g',       intake_window:'evening',  note:'Before bed for slow overnight aminos',              icon:'🥤', aliases:['casein']                      },
  { name:'L-carnitine',            dose:'1–2g',         intake_window:'morning',  note:'With carbs for best uptake',                        icon:'🏋️', aliases:['carnitine']                   },
  { name:'Acetyl-L-carnitine',     dose:'500mg–2g',     intake_window:'morning',  note:'Cognitive variant — crosses BBB',                   icon:'🧠', aliases:['alcar']                       },
  { name:'Vitamin D3',             dose:'2000–5000 IU', intake_window:'lunch',    note:'Fat-soluble — take with biggest meal',              icon:'☀️', aliases:['vit d','vitamin d','d3']      },
  { name:'Vitamin K2 (MK-7)',      dose:'100–200 mcg',  intake_window:'lunch',    note:'Pairs with D3 — same meal',                         icon:'💊', aliases:['vit k','vitamin k','k2']      },
  { name:'Vitamin C',              dose:'500–1000mg',   intake_window:'morning',  note:'Water-soluble — split if over 500mg',               icon:'🍊', aliases:['vit c','ascorbic acid']       },
  { name:'Vitamin B12',            dose:'500–1000mcg',  intake_window:'morning',  note:'Methylcobalamin form preferred',                    icon:'⚡', aliases:['b12','methylcobalamin']       },
  { name:'B-complex',              dose:'1 cap',        intake_window:'morning',  note:'All B vitamins — energy',                           icon:'⚡', aliases:['b complex','b vitamins']      },
  { name:'Omega-3 (Fish oil)',     dose:'2–3g EPA+DHA', intake_window:'lunch',    note:'With biggest fatty meal',                           icon:'🐟', aliases:['omega 3','fish oil','epa','dha']},
  { name:'Magnesium glycinate',    dose:'200–400mg',    intake_window:'evening',  note:'30–60 min before bed — sleep helper',               icon:'🌙', aliases:['magnesium','mag glycinate']   },
  { name:'Magnesium L-threonate',  dose:'144mg elemental',intake_window:'evening',note:'Cognitive variant — crosses BBB',                  icon:'🧠', aliases:['magtein','threonate']         },
  { name:'Zinc',                   dose:'15–30mg',      intake_window:'evening',  note:'With food — not with calcium or iron',              icon:'💊', aliases:['zinc']                        },
  { name:'L-theanine',             dose:'100–200mg',    intake_window:'morning',  note:'Stacks with caffeine 2:1',                          icon:'🧠', aliases:['theanine']                    },
  { name:'Rhodiola rosea',         dose:'200–400mg',    intake_window:'morning',  note:'Adaptogen — energy and stress',                     icon:'🌿', aliases:['rhodiola']                    },
  { name:"Lion's mane",            dose:'500–1000mg',   intake_window:'morning',  note:'Cognitive support — daily',                         icon:'🍄', aliases:['lions mane']                  },
  { name:'Ashwagandha',            dose:'300–600mg',    intake_window:'evening',  note:'KSM-66 form — stress and cortisol',                 icon:'🌿', aliases:['ashwagandha','ksm-66']        },
  { name:'Melatonin',              dose:'0.3–3mg',      intake_window:'evening',  note:'30–60 min before bed — start low',                  icon:'🌙', aliases:['melatonin']                   },
  { name:'Probiotics',             dose:'10–50B CFU',   intake_window:'morning',  note:'Empty stomach or with food',                        icon:'🦠', aliases:['probiotic']                   },
  { name:'Curcumin',               dose:'500–1000mg',   intake_window:'lunch',    note:'With black pepper + fat',                           icon:'🌿', aliases:['curcumin','turmeric']         },
  { name:'CoQ10 / Ubiquinol',      dose:'100–200mg',    intake_window:'lunch',    note:'Fat-soluble — with biggest meal',                   icon:'💊', aliases:['coq10','ubiquinol']           },
  { name:'Collagen peptides',      dose:'10–20g',       intake_window:'anytime',  note:'With vitamin C for synthesis',                      icon:'💅', aliases:['collagen']                    },
  { name:'NAC',                    dose:'600–1800mg',   intake_window:'morning',  note:'Glutathione precursor — split doses',               icon:'💊', aliases:['nac','n-acetyl cysteine']     },
];

let _sItems = [], _sTaken = {}, _sDay = null, _sDate = getActiveDate(); // _sDay : jour passé choisi, sinon null
{
  const sd = document.getElementById('sDate'); sd.value = sd.max = _sDate;
  sd.addEventListener('change', () => { if (!sd.value || sd.value > sd.max) sd.value = sd.max; _sDay = sd.value === getActiveDate() ? null : sd.value; renderStack(); });
}

async function loadStackData() {
  _sDate = _sDay || getActiveDate();
  { const sd = document.getElementById('sDate'); sd.max = getActiveDate(); if (!_sDay) sd.value = _sDate; }
  [_sItems, _sTaken] = await Promise.all([StackData.loadItems(), StackData.loadTaken(_sDate)]);
  if (!_sItems.length) _sItems = await StackData.replaceAllItems(STACK_DEFAULTS);
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function metaText(item) { const p=[]; if(item.dose) p.push(item.dose); if(item.note) p.push(item.note); return p.join(' · '); }

async function renderStack() {
  await loadStackData();
  const total = _sItems.length;
  const taken = _sItems.filter(i => _sTaken[i.id]).length;
  document.getElementById('stackProgressText').textContent = `${taken} / ${total} ${_sDate === getActiveDate() ? 'pris aujourd’hui' : 'pris le ' + TZ.fmtFr(_sDate, { day: 'numeric', month: 'long' })} · remis à zéro à 6 h`;
  document.getElementById('stackProgressBar').style.width = (total ? (taken/total)*100 : 0) + '%';
  if (!window.__rowProgress) window.__rowProgress = {};
  window.__rowProgress.stack = { done: taken, total };
  window.dispatchEvent(new CustomEvent('rowprogress'));

  const groupsEl = document.getElementById('stackGroups');
  groupsEl.innerHTML = '';
  const nowHour = TZ.nowHour();

  STACK_WINDOWS.forEach(win => {
    const winItems = _sItems.filter(i => (i.intake_window||'anytime') === win.key);
    if (!winItems.length) return;
    const group = document.createElement('div');
    group.className = 'stack-window';
    group.innerHTML = `<div class="stack-window-header"><span class="stack-window-icon">${win.icon}</span><span class="stack-window-title">${win.title}</span><span class="stack-window-time">${win.time}</span></div>`;
    const past = win.cutoffHour !== null && nowHour > win.cutoffHour;
    winItems.forEach(item => {
      const isTaken = !!_sTaken[item.id];
      const isMissed = !isTaken && past;
      const isLow = !!item.low_stock;
      const row = document.createElement('div');
      row.className = 'stack-item' + (isTaken?' taken':'') + (isMissed?' missed':'');
      let tagHtml = '';
      if (item.tag === 'stack') tagHtml = '<span class="stack-item-tag tag-stack">stack</span>';
      else if (item.tag === 'not-ordered') tagHtml = '<span class="stack-item-tag tag-not-ordered">à commander</span>';
      row.innerHTML = `
        <button class="stack-check ${isTaken?'checked':''}" data-action="toggle" data-id="${item.id}">${isTaken?'✓':''}</button>
        <div class="stack-item-body">
          <div class="stack-item-name" data-edit="name" data-id="${item.id}"><span class="stack-item-name-text">${escapeHtml(item.name)}</span>${tagHtml}</div>
          <div class="stack-item-meta" data-edit="meta" data-id="${item.id}">${escapeHtml(metaText(item))}</div>
        </div>
        <button class="stack-low-btn ${isLow?'is-low':''}" data-action="low" data-id="${item.id}">Bientôt fini</button>
        <button class="stack-item-del" data-action="del" data-id="${item.id}">×</button>`;
      group.appendChild(row);
    });
    groupsEl.appendChild(group);
  });
  if (!groupsEl.children.length) groupsEl.innerHTML = `<div class="stack-window-empty">Rien pour l’instant. Ajoute le premier ci-dessous.</div>`;
  renderTicker();
}

let _tickIdx=0, _tickInterval=null, _tickIssues=[];
function getStackIssues() {
  const nowHour = TZ.nowHour();
  const missed=[], low=[];
  _sItems.forEach(item => {
    const win = STACK_WINDOWS.find(w => w.key===(item.intake_window||'anytime'));
    if (win && win.cutoffHour!==null && nowHour>win.cutoffHour && !_sTaken[item.id])
      missed.push({ type:'missed', text:`${item.name} · oublié (${win.title.toLowerCase()})` });
    if (item.low_stock) low.push({ type:'low', text:`${item.name} — running low, reorder soon` });
  });
  return [...missed, ...low];
}
function renderTicker() {
  const issues = getStackIssues();
  const ticker = document.getElementById('stackTicker');
  const msg = document.getElementById('stackTickerMsg');
  const cnt = document.getElementById('stackTickerCount');
  _tickIssues = issues;
  if (!issues.length) { msg.textContent='Tout est pris, continue comme ça'; ticker.classList.remove('status-low','status-missed'); cnt.textContent=`0/${_sItems.length}`; _tickIdx=0; return; }
  ticker.classList.remove('status-low','status-missed');
  ticker.classList.add(issues.some(i=>i.type==='missed') ? 'status-missed' : 'status-low');
  if (_tickIdx >= issues.length) _tickIdx = 0;
  msg.textContent = issues[_tickIdx].text;
  cnt.textContent = `${issues.length}/${_sItems.length}`;
}
function cycleTicker() {
  if (_tickIssues.length<=1) { renderTicker(); return; }
  const msg = document.getElementById('stackTickerMsg');
  msg.classList.add('is-fading');
  setTimeout(() => { _tickIdx++; renderTicker(); msg.classList.remove('is-fading'); }, 280);
}
function startTicker() { if(_tickInterval) clearInterval(_tickInterval); _tickInterval=setInterval(cycleTicker,5000); }

document.getElementById('stackGroups').addEventListener('click', e => {
  const btn = e.target.closest('[data-action]'); if (!btn) return;
  e.stopPropagation();
  const id = btn.dataset.id;
  if (btn.dataset.action==='toggle') { window.haptic && window.haptic(_sTaken[id] ? 'light' : 'success'); StackData.setTaken(id,_sDate,!_sTaken[id]).then(renderStack); }
  else if (btn.dataset.action==='low') { const it=_sItems.find(i=>i.id===id); if(it) StackData.updateItem(id,{low_stock:!it.low_stock}).then(renderStack); }
  else if (btn.dataset.action==='del') StackData.deleteItem(id).then(renderStack);
});
document.getElementById('stackGroups').addEventListener('pointerdown', e => {
  const btn = e.target.closest('[data-action="del"]'); if (!btn) return;
  e.preventDefault(); e.stopPropagation();
  StackData.deleteItem(btn.dataset.id).then(renderStack);
});
document.getElementById('stackGroups').addEventListener('click', e => {
  const el = e.target.closest('[data-edit]');
  if (!el || e.target.closest('[data-action]') || el.getAttribute('contenteditable')==='true') return;
  startEdit(el);
});

function placeCaretAtEnd(el) { const r=document.createRange(); r.selectNodeContents(el); r.collapse(false); const s=window.getSelection(); s.removeAllRanges(); s.addRange(r); }
function startEdit(el) {
  const id=el.dataset.id, field=el.dataset.edit;
  if (field==='name') {
    const span=el.querySelector('.stack-item-name-text'); if(!span) return;
    span.setAttribute('contenteditable','true'); span.style.cssText='outline:1px solid var(--border-strong);outline-offset:4px;border-radius:4px';
    span.focus(); placeCaretAtEnd(span);
    const done=(commit)=>{ span.removeAttribute('contenteditable'); span.style.cssText=''; if(commit){const v=span.textContent.trim(); if(v) StackData.updateItem(id,{name:v}).then(renderStack); else renderStack();} else renderStack(); };
    span.addEventListener('blur',()=>done(true),{once:true});
    span.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault();span.blur();} if(e.key==='Escape'){span.blur();renderStack();} });
  }
  if (field==='meta') {
    el.setAttribute('contenteditable','true'); el.focus(); placeCaretAtEnd(el);
    const done=(commit)=>{ el.removeAttribute('contenteditable'); if(commit){const parts=el.textContent.trim().split(/\s*·\s*/); Promise.all([StackData.updateItem(id,{dose:parts[0]||''}),StackData.updateItem(id,{note:parts.slice(1).join(' · ')})]).then(renderStack);} else renderStack(); };
    el.addEventListener('blur',()=>done(true),{once:true});
    el.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault();el.blur();} if(e.key==='Escape'){el.blur();renderStack();} });
  }
}

const _nameIn=document.getElementById('stackAddName');
const _doseIn=document.getElementById('stackAddDose');
const _winSel=document.getElementById('stackAddWindow');
const _addBtn=document.getElementById('stackAddBtn');
const _resEl =document.getElementById('stackSearchResults');
let _pendNote='';

function searchSupplements(q) {
  const ql=q.toLowerCase().trim(); if(!ql) return [];
  const starts=[], contains=[];
  SUPPLEMENT_DB.forEach(s => {
    const all=[s.name.toLowerCase(),...(s.aliases||[]).map(a=>a.toLowerCase())];
    if(all.some(n=>n.startsWith(ql))) starts.push(s);
    else if(all.some(n=>n.includes(ql))) contains.push(s);
  });
  return [...starts,...contains].slice(0,6);
}
function renderSearchResults(q) {
  const m=searchSupplements(q);
  if(!q.trim()||!m.length){_resEl.hidden=true;_resEl.innerHTML='';return;}
  _resEl.hidden=false;
  _resEl.innerHTML=m.map(s=>{const wm=STACK_WINDOWS.find(w=>w.key===s.intake_window)||STACK_WINDOWS[3]; return `<button class="stack-result" data-name="${escapeHtml(s.name)}" data-dose="${escapeHtml(s.dose)}" data-intake-window="${s.intake_window}" data-note="${escapeHtml(s.note)}"><div class="stack-result-icon">${s.icon||'💊'}</div><div class="stack-result-body"><div class="stack-result-name">${escapeHtml(s.name)}</div><div class="stack-result-meta">${escapeHtml(s.dose)} · ${wm.icon} ${wm.title.toLowerCase()} · ${escapeHtml(s.note)}</div></div></button>`;}).join('');
}
_nameIn.addEventListener('input',()=>{ renderSearchResults(_nameIn.value); _pendNote=''; });
_nameIn.addEventListener('focus',()=>{ if(_nameIn.value.trim()) renderSearchResults(_nameIn.value); });
document.addEventListener('click',e=>{ if(!e.target.closest('.stack-name-wrap')) _resEl.hidden=true; });
_resEl.addEventListener('click',e=>{ const btn=e.target.closest('.stack-result'); if(!btn) return; _nameIn.value=btn.dataset.name; _doseIn.value=btn.dataset.dose; _winSel.value=btn.dataset.intakeWindow; _pendNote=btn.dataset.note; _resEl.hidden=true; _addBtn.focus(); });
const _stackSheet = document.getElementById('stackAddSheetBg');
_addBtn.addEventListener('click',()=>{
  const name=_nameIn.value.trim(); if(!name) return;
  StackData.addItem({name,dose:_doseIn.value.trim(),intake_window:['morning','lunch','evening','anytime'].includes(_winSel.value)?_winSel.value:'anytime',note:_pendNote,tag:null,ordered:true}).then(renderStack);
  _nameIn.value=''; _doseIn.value=''; _pendNote=''; _resEl.hidden=true;
  _stackSheet.classList.remove('show');
});
document.getElementById('stackAddTriggerBtn').addEventListener('click',()=>{
  window.haptic&&window.haptic('light');
  _stackSheet.classList.add('show');
  setTimeout(()=>_nameIn.focus(),360);
});
_stackSheet.addEventListener('click',e=>{ if(e.target===_stackSheet) _stackSheet.classList.remove('show'); });
[_nameIn,_doseIn].forEach(inp=>inp.addEventListener('keydown',e=>{
  if(e.key==='Enter'){if(!_resEl.hidden&&inp===_nameIn){const f=_resEl.querySelector('.stack-result');if(f){e.preventDefault();f.click();return;}} _addBtn.click();}
  if(e.key==='Escape'){ _resEl.hidden=true; _stackSheet.classList.remove('show'); }
}));

setInterval(renderStack, 60000);
StackData.subscribeItems(renderStack);
StackData.subscribeLogs(renderStack);
await renderStack().catch(e => console.error('renderStack', e)); // ne bloque pas Eau et Nutrition ; réessayé chaque minute
startTicker();

// ════════════════════════════════════════════════════════════
// WATER TAB
// ════════════════════════════════════════════════════════════

const SUBSTANCE_DB = [
  { id:'adderall',   name:'Adderall (mixed amphetamine salts)', cat:'ADHD stim',    unit:'mg',           defaultDose:20,  mlPerUnit:25,   note:'Stim · reduces thirst signal' },
  { id:'concerta',   name:'Concerta (methylphenidate ER)',      cat:'ADHD stim',    unit:'mg',           defaultDose:36,  mlPerUnit:13.9, note:'Stim · reduces thirst signal' },
  { id:'vyvanse',    name:'Vyvanse (lisdexamfetamine)',         cat:'ADHD stim',    unit:'mg',           defaultDose:50,  mlPerUnit:10,   note:'Stim prodrug · long acting'   },
  { id:'ritalin',    name:'Ritalin IR (methylphenidate)',       cat:'ADHD stim',    unit:'mg',           defaultDose:20,  mlPerUnit:20,   note:'Short-acting stim'            },
  { id:'modafinil',  name:'Modafinil',                          cat:'Wakefulness',  unit:'mg',           defaultDose:200, mlPerUnit:1.75, note:'Mild dehydrating effect'      },
  { id:'lithium',    name:'Lithium',                            cat:'Mood',         unit:'mg',           defaultDose:600, mlPerUnit:1.67, note:'Critical — narrow therapeutic window' },
  { id:'hctz',       name:'Hydrochlorothiazide (HCTZ)',         cat:'Diuretic',     unit:'mg',           defaultDose:25,  mlPerUnit:40,   note:'Direct diuretic'              },
  { id:'lasix',      name:'Furosemide (Lasix)',                 cat:'Diuretic',     unit:'mg',           defaultDose:40,  mlPerUnit:30,   note:'Loop diuretic'                },
  { id:'nicotine',   name:'Nicotine pouch (Velo / Zyn)',        cat:'Stim',         unit:'pouches/day',  defaultDose:4,   mlPerUnit:62.5, note:'Dry mouth'                    },
  { id:'alcohol',    name:'Alcohol',                            cat:'Depressant',   unit:'drinks/day',   defaultDose:1,   mlPerUnit:400,  note:'~10 ml urine per gram ethanol' },
  { id:'cannabis',   name:'Cannabis / THC',                     cat:'Other',        unit:'sessions/day', defaultDose:1,   mlPerUnit:250,  note:'Cottonmouth'                  },
  { id:'creatine',   name:'Creatine monohydrate',               cat:'Supplement',   unit:'g/day',        defaultDose:5,   mlPerUnit:80,   note:'Pulls water into muscle cells' },
  { id:'preworkout', name:'Pre-workout (caffeine + others)',    cat:'Stim',         unit:'servings/day', defaultDose:1,   mlPerUnit:300,  note:'High-stim formula'            },
  { id:'sertraline', name:'SSRI (sertraline / escitalopram)',   cat:'SSRI',         unit:'mg',           defaultDose:50,  mlPerUnit:4,    note:'Mild dry mouth'               },
  { id:'wellbutrin', name:'Bupropion (Wellbutrin)',             cat:'NDRI',         unit:'mg',           defaultDose:300, mlPerUnit:1.17, note:'Stim-like profile'            },
];

function wSubExtraMl(s) { return Math.max(0, ((s.dose!=null?s.dose:s.defaultDose)||0)*(s.mlPerUnit||0)); }
function wSubDoseLabel(s) { return (s.dose!=null?s.dose:s.defaultDose)+' '+(s.unit||''); }
function wEsc(s) { return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
const w$ = id => document.getElementById(id);

function wNormalize(s) {
  s=s||{}; s.unit=s.unit||'bottle'; s.bottleMl=s.bottleMl||500; s.glassMl=s.glassMl||250; s.weightUnit=s.weightUnit||'kg';
  s.profile=Object.assign({weightKg:75,age:25,sex:'m',activityHrsPerWeek:5},s.profile||{});
  s.caffeineMgPerDay=(s.caffeineMgPerDay!=null)?s.caffeineMgPerDay:200;
  s.substances=Array.isArray(s.substances)?s.substances:[];
  s.logs=(s.logs&&typeof s.logs==='object')?s.logs:{};
  return s;
}

let wState = wNormalize({});

function wSave() {
  WaterData.saveProfile({
    unit:wState.unit, bottle_ml:wState.bottleMl, glass_ml:wState.glassMl, weight_unit:wState.weightUnit,
    weight_kg:wState.profile.weightKg, age:wState.profile.age, sex:wState.profile.sex,
    activity_hrs_per_week:wState.profile.activityHrsPerWeek, caffeine_mg_per_day:wState.caffeineMgPerDay,
    substances:wState.substances
  }).catch(console.error);
}

function wDk(d) { return TZ.dateStr(d); } // jour à Toronto
let _wDay = null; // jour choisi ; null = aujourd'hui, même si l'app reste ouverte après minuit
function wToday() { return _wDay || wDk(new Date()); }
function wCount() { return wState.logs[wToday()]||0; }
function wSetCount(n) { const k=wToday(); const c=Math.max(0,n); if(c===0) delete wState.logs[k]; else wState.logs[k]=c; WaterData.setLogCount(k,c).catch(console.error); }

function wCalcTarget() {
  const p=wState.profile; const wKg=wState.weightUnit==='lb'?p.weightKg/2.20462:p.weightKg;
  const base=wKg*35; const exercise=(p.activityHrsPerWeek||0)/7*500;
  const caffeine=Math.max(0,(wState.caffeineMgPerDay||0)-200)*1.5;
  const subs=(wState.substances||[]).reduce((s,x)=>s+wSubExtraMl(x),0);
  let adj=0; if(p.sex==='m') adj+=200; if((p.age||0)>=50) adj+=100;
  return {base,exercise,caffeine,subs,adjust:adj,total:base+exercise+caffeine+subs+adj};
}
function wVolMl() { return {bottle:wState.bottleMl||500,glass:wState.glassMl||250,oz:30,ml:1}[wState.unit]||500; }
function wPlural() { return {bottle:'bouteilles',glass:'verres',oz:'oz',ml:'ml'}[wState.unit]||'bottles'; }
function wSingular() { return {bottle:'bouteille',glass:'verre',oz:'oz',ml:'ml'}[wState.unit]||'bottle'; }
function wFmt(ml) { return ml>=1000?(ml/1000).toFixed(1)+' L':Math.round(ml)+' ml'; }

function wRenderWater() {
  const calc=wCalcTarget(); const tgt=Math.ceil(calc.total/wVolMl()); const cnt=wCount();
  w$('wWaterUnitLabel').textContent=wPlural().replace(/^./,c=>c.toUpperCase())+' ' + (_wDay ? 'le ' + TZ.fmtFr(_wDay, { day: 'numeric', month: 'long' }) : 'aujourd’hui');
  w$('wWaterNum').textContent=cnt; w$('wWaterTarget').textContent='/ '+tgt;
  w$('wWaterPlusLabel').textContent='Ajouter 1 '+wSingular();
  const pct=(cnt/tgt)*100; const fill=w$('wWaterBarFill');
  fill.style.width=Math.min(150,pct)/1.5+'%'; fill.classList.toggle('over',pct>100);
  w$('wWaterBarMin').textContent='0'; w$('wWaterBarMax').textContent=Math.ceil(tgt*1.5)+'+';
  w$('wWaterBarZoneStart').style.left=(65/1.5)+'%'; w$('wWaterBarZoneEnd').style.left=(100/1.5)+'%';
  const h=w$('wWaterHelper');
  if(cnt===0){h.textContent='Commence la journée avec un premier.';h.classList.remove('good');}
  else if(pct<50){h.textContent='En retard : bois-en un dans l’heure.';h.classList.remove('good');}
  else if(pct<100){h.textContent=(tgt-cnt)+' à boire. Bon rythme.';h.classList.remove('good');}
  else if(pct<130){h.textContent='✓ Objectif atteint. Ajoutes-en si tu t’entraînes ce soir.';h.classList.add('good');}
  else{h.textContent='Bien au-delà de l’objectif.';h.classList.add('good');}
  w$('wWaterMinusBtn').disabled=cnt<=0;
  wRenderWhy(calc,tgt);
  if(!_wDay){
  if(!window.__rowProgress) window.__rowProgress={};
  window.__rowProgress.water={done:cnt,total:tgt};
  window.dispatchEvent(new CustomEvent('rowprogress'));
  } else if(cnt<tgt) { h.textContent=''; }
  wRenderHistory(); wRenderSpark(tgt);
}

function wRenderWhy(calc,tgt) {
  const wd=wState.profile.weightKg.toFixed(0); const u=wState.weightUnit;
  let h=`<div class="why-row"><span class="why-label">Base (${wd} ${u} × 35 ml)</span><span class="why-val">${wFmt(calc.base)}</span></div>`;
  if(calc.exercise>0) h+=`<div class="why-row"><span class="why-label">+ Sport (${wState.profile.activityHrsPerWeek} h/sem.)</span><span class="why-val">+ ${wFmt(calc.exercise)}</span></div>`;
  if(calc.caffeine>0) h+=`<div class="why-row"><span class="why-label">+ Caféine (${wState.caffeineMgPerDay} mg/jour)</span><span class="why-val">+ ${wFmt(calc.caffeine)}</span></div>`;
  (wState.substances||[]).forEach(s=>{ h+=`<div class="why-row"><span class="why-label">+ ${wEsc(s.name)} (${wEsc(wSubDoseLabel(s))})</span><span class="why-val">+ ${wFmt(wSubExtraMl(s))}</span></div>`; });
  if(calc.adjust>0) h+=`<div class="why-row"><span class="why-label">+ Ajustement sexe / âge</span><span class="why-val">+ ${wFmt(calc.adjust)}</span></div>`;
  h+=`<div class="why-row total"><span class="why-label">Objectif du jour</span><span class="why-val">${wFmt(calc.total)} ≈ ${tgt} ${wPlural()}</span></div>`;
  w$('wWhyBody').innerHTML=h;
}

function wRenderHistory() {
  const tgt=Math.ceil(wCalcTarget().total/wVolMl());
  const dows=['dim.','lun.','mar.','mer.','jeu.','ven.','sam.'];
  const days=[];
  for(let i=6;i>=1;i--){const d=new Date();d.setDate(d.getDate()-i);days.push({d,k:wDk(d)});}
  w$('wHistList').innerHTML=days.map(({d,k})=>{
    const cnt=wState.logs[k]||0; const pct=Math.min(100,(cnt/tgt)*100);
    return `<div class="hist-row"><span class="hist-date">${dows[d.getDay()]} ${d.getDate()}/${d.getMonth()+1}</span><div class="hist-bar-wrap"><div class="hist-bar-fill ${cnt>=tgt?'':'miss'}" style="width:${pct}%"></div></div><span class="hist-count">${cnt}/${tgt}</span></div>`;
  }).join('')||'<div style="text-align:center;font-size:12px;color:var(--text-tertiary);padding:12px 0">Rien d’enregistré.</div>';
}

function wRenderSpark(tgt) {
  const svg=w$('wSparkSvg'); const W=280,H=70,pad=4,days=14; const data=[];
  for(let i=days-1;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);data.push(wState.logs[wDk(d)]||0);}
  const max=Math.max(tgt,...data)||1; const colW=(W-pad*2)/data.length; const bW=colW*0.7;
  const ty=H-pad-(tgt/max)*(H-pad*2);
  let html=`<line class="spark-target" x1="0" x2="${W}" y1="${ty.toFixed(1)}" y2="${ty.toFixed(1)}"/>`;
  data.forEach((v,i)=>{const x=pad+i*colW+(colW-bW)/2;const h=(v/max)*(H-pad*2);html+=`<rect class="${v>=tgt?'spark-bar':'spark-bar miss'}" x="${x.toFixed(1)}" y="${(H-pad-h).toFixed(1)}" width="${bW.toFixed(1)}" height="${Math.max(0,h).toFixed(1)}" rx="2"/>`;});
  svg.innerHTML=html;
}

w$('wWaterPlusBtn').addEventListener('click',()=>{ window.haptic && window.haptic('success'); wSetCount(wCount()+1); wRenderWater(); const b=w$('wWaterPlusBtn'); b.style.transform='scale(0.97)'; setTimeout(()=>{b.style.transform='';},120); });
w$('wWaterMinusBtn').addEventListener('click',()=>{ window.haptic && window.haptic('light'); wSetCount(Math.max(0,wCount()-1)); wRenderWater(); });
w$('wWhyToggle').addEventListener('click',()=>{ const b=w$('wWhyBody'); b.classList.toggle('show'); w$('wWhyToggle').setAttribute('aria-expanded',b.classList.contains('show')?'true':'false'); });

function wRenderSettings() {
  w$('wSetWeight').value=wState.profile.weightKg; w$('wSetAge').value=wState.profile.age;
  w$('wSetActivity').value=wState.profile.activityHrsPerWeek; w$('wSetCaffeine').value=wState.caffeineMgPerDay;
  w$('wSetBottleMl').value=wState.bottleMl; w$('wSetGlassMl').value=wState.glassMl;
  wSegActive('wSetUnit',wState.unit,'u'); wSegActive('wSetWeightUnit',wState.weightUnit,'u'); wSegActive('wSetSex',wState.profile.sex,'s');
  wRenderSubs();
}
function wSegActive(id,val,attr) { w$(id).querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset[attr]===val)); }
function wBindSeg(id,attr,fn) { w$(id).querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{ w$(id).querySelectorAll('button').forEach(x=>x.classList.remove('active')); b.classList.add('active'); fn(b.dataset[attr]); })); }
wBindSeg('wSetUnit','u',v=>{wState.unit=v;wSave();wRenderWater();});
wBindSeg('wSetWeightUnit','u',v=>{wState.weightUnit=v;wSave();wRenderWater();});
wBindSeg('wSetSex','s',v=>{wState.profile.sex=v;wSave();wRenderWater();});
['wSetWeight','wSetAge','wSetActivity','wSetCaffeine','wSetBottleMl','wSetGlassMl'].forEach(id=>{
  w$(id).addEventListener('input',()=>{
    const v=parseFloat(w$(id).value);
    if(id==='wSetWeight') wState.profile.weightKg=v||0;
    else if(id==='wSetAge') wState.profile.age=v||0;
    else if(id==='wSetActivity') wState.profile.activityHrsPerWeek=v||0;
    else if(id==='wSetCaffeine') wState.caffeineMgPerDay=v||0;
    else if(id==='wSetBottleMl') wState.bottleMl=v||500;
    else if(id==='wSetGlassMl') wState.glassMl=v||250;
    wSave(); wRenderWater();
  });
});

function wRenderSubs() {
  const list=w$('wSubsList');
  if(!wState.substances||!wState.substances.length){list.innerHTML='<div style="font-size:12px;color:var(--text-tertiary);text-align:center;padding:14px 0;font-style:italic;">Aucune substance ajoutée.</div>';return;}
  list.innerHTML=wState.substances.map((s,i)=>`<div class="w-sub-row"><div class="w-sub-row-info"><div class="w-sub-row-name">${wEsc(s.name)}</div><div class="w-sub-row-meta">+ ${wFmt(wSubExtraMl(s))} / jour · ${wEsc(s.cat||'')}</div></div><div class="w-sub-row-dose"><input type="number" class="w-sub-dose-input" data-i="${i}" min="0" step="0.5" value="${s.dose!=null?s.dose:s.defaultDose}"><span class="w-sub-dose-unit">${wEsc(s.unit||'')}</span></div><button class="w-sub-row-del" data-i="${i}">×</button></div>`).join('');
  list.querySelectorAll('.w-sub-dose-input').forEach(inp=>{inp.addEventListener('input',()=>{const i=parseInt(inp.dataset.i,10);wState.substances[i].dose=parseFloat(inp.value)||0;wSave();inp.closest('.w-sub-row').querySelector('.w-sub-row-meta').textContent='+ '+wFmt(wSubExtraMl(wState.substances[i]))+' / jour · '+(wState.substances[i].cat||'');wRenderWater();});});
  list.querySelectorAll('.w-sub-row-del').forEach(b=>b.addEventListener('click',()=>{wState.substances.splice(parseInt(b.dataset.i,10),1);wSave();wRenderSubs();wRenderWater();}));
}

w$('wSubSearch').addEventListener('input',e=>{
  const q=e.target.value.trim().toLowerCase(); const res=w$('wSubResults');
  if(!q){res.classList.remove('show');res.innerHTML='';return;}
  const m=SUBSTANCE_DB.filter(s=>s.name.toLowerCase().includes(q)||s.cat.toLowerCase().includes(q)).slice(0,8);
  if(!m.length){res.innerHTML='<div class="w-search-result"><span class="w-search-result-name">Aucun résultat</span></div>';res.classList.add('show');return;}
  res.innerHTML=m.map(s=>`<div class="w-search-result" data-id="${s.id}"><span class="w-search-result-name">${wEsc(s.name)} <span class="w-search-result-add">+</span></span><span class="w-search-result-meta">${wEsc(s.cat)} · ${s.defaultDose} ${wEsc(s.unit)} → ~${wFmt((s.defaultDose||0)*(s.mlPerUnit||0))}/day</span></div>`).join('');
  res.classList.add('show');
  res.querySelectorAll('.w-search-result').forEach(el=>el.addEventListener('click',()=>{
    const sub=SUBSTANCE_DB.find(x=>x.id===el.dataset.id); if(!sub) return;
    if((wState.substances||[]).find(x=>x.id===sub.id)){alert('Déjà ajouté. Modifie la dose ci-dessous.');return;}
    wState.substances.push({id:sub.id,name:sub.name,cat:sub.cat,unit:sub.unit,mlPerUnit:sub.mlPerUnit,defaultDose:sub.defaultDose,dose:sub.defaultDose});
    wSave(); w$('wSubSearch').value=''; res.classList.remove('show'); wRenderSubs(); wRenderWater();
  }));
});
document.addEventListener('click',e=>{ if(!e.target.closest('.w-search-wrap')) w$('wSubResults').classList.remove('show'); });
w$('wSettingsBtn').addEventListener('click',()=>{ wRenderSettings(); w$('wSetModalBg').classList.add('show'); });
w$('wSetClose').addEventListener('click',()=>w$('wSetModalBg').classList.remove('show'));
w$('wSetReset').addEventListener('click',async()=>{
  if(!confirm('Effacer tout l’historique et les réglages de l’eau ?')) return;
  wState=wNormalize({});
  await WaterData.saveProfile({unit:wState.unit,bottle_ml:wState.bottleMl,glass_ml:wState.glassMl,weight_unit:wState.weightUnit,weight_kg:wState.profile.weightKg,age:wState.profile.age,sex:wState.profile.sex,activity_hrs_per_week:wState.profile.activityHrsPerWeek,caffeine_mg_per_day:wState.caffeineMgPerDay,substances:wState.substances});
  await WaterData.setLogCount(wToday(),0);
  w$('wSetModalBg').classList.remove('show'); wRenderWater();
});

async function initWaterTab() {
  const prof=await WaterData.loadProfile();
  if(prof){
    wState=wNormalize({unit:prof.unit,bottleMl:prof.bottle_ml,glassMl:prof.glass_ml,weightUnit:prof.weight_unit,profile:{weightKg:prof.weight_kg,age:prof.age,sex:prof.sex,activityHrsPerWeek:prof.activity_hrs_per_week},caffeineMgPerDay:prof.caffeine_mg_per_day,substances:prof.substances||[]});
  }
  const today=new Date();
  const keys=Array.from({length:14},(_,i)=>{const d=new Date(today);d.setDate(today.getDate()-i);return wDk(d);});
  const counts=await Promise.all(keys.map(k=>WaterData.loadLog(k)));
  keys.forEach((k,i)=>{ if(counts[i]>0) wState.logs[k]=counts[i]; });
  const wd = w$('wDate'); wd.value = wd.max = TZ.todayStr();
  wd.addEventListener('change', async () => {
    const t = TZ.todayStr(); if (!wd.value || wd.value > t) wd.value = t;
    _wDay = wd.value === t ? null : wd.value; const k = wToday();
    if (!(k in wState.logs)) { try { const n = await WaterData.loadLog(k); if (n > 0) wState.logs[k] = n; } catch (e) { console.error(e); } }
    wRenderWater();
  });
  WaterData.subscribeLog(()=>{ WaterData.loadLog(wToday()).then(n=>{wState.logs[wToday()]=n;wRenderWater();}).catch(console.error); });
  wRenderWater();
}

// ════════════════════════════════════════════════════════════
// NUTRITION TAB
// ════════════════════════════════════════════════════════════
// Toutes les dates « jour » sont en America/Toronto (js/tz.js).

let _nutProfile = null;
let _nutProfileState = 'loading';   // 'loading' | 'ready' | 'error'  (bug profil : on n'enregistre que si 'ready')
let _nutTargets = NutData.computeDailyTargets(null);
let _nutLogs = [];
let _nutDate = TZ.todayStr();
let _nutWeighIns = [];
let _nutFavs = [];
let _nutFavIds = new Set();
let _nutRecents = [];
let _nutPickerFood = null;
let _nutPickerMeal = null;
let _nutProfSexVal = 'male';
let _nutProfGoalVal = 'maintain';
let _actGymKcal = 0, _actRunKcal = 0, _actSwimKcal = 0;

function nutTodayStr() { return TZ.todayStr(); }
function nutEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function nutR(n, d=0) { return Number(n||0).toFixed(d); }
function nutKg(n, d=1) { return n == null ? '—' : Number(n).toFixed(d).replace('.', ','); }
function nutInt(n) { return n == null ? '—' : Math.round(n).toLocaleString('fr-CA'); }

function nutFmtDate(str) { return TZ.fmtFr(str, { weekday:'short', day:'numeric', month:'short' }); }
function nutDateLabel(str) {
  const today = nutTodayStr();
  if (str === today) return 'Aujourd’hui · ' + nutFmtDate(str);
  if (str === TZ.addDays(today, -1)) return 'Hier · ' + nutFmtDate(str);
  return nutFmtDate(str);
}
function nutAgo(dateStr) {
  const d = TZ.diffDays(dateStr, nutTodayStr());
  if (d <= 0) return 'aujourd’hui';
  if (d === 1) return 'hier';
  return 'il y a ' + d + ' j';
}
function nutDefaultMeal() {
  const h = TZ.nowHour();
  if (h < 11) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h >= 17 && h < 21.5) return 'dinner';
  return 'snacks';
}
function nutToast(msg) {
  let t = document.getElementById('nutToast');
  if (!t) {
    t = document.createElement('div'); t.id = 'nutToast';
    t.style.cssText = 'position:fixed;left:50%;bottom:calc(90px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--bg-card);color:var(--text-primary);border:1px solid var(--border-strong);border-radius:12px;padding:10px 14px;font-size:13px;z-index:300;box-shadow:0 10px 30px rgba(0,0,0,.45);max-width:90vw;text-align:center;transition:opacity .25s;pointer-events:none';
    document.body.appendChild(t);
  }
  t.textContent = msg; t.style.opacity = '1';
  clearTimeout(t._h); t._h = setTimeout(() => { t.style.opacity = '0'; }, 2600);
}

// ── Date navigation ──
document.getElementById('nutPrevDay').addEventListener('click', () => {
  _nutDate = TZ.addDays(_nutDate, -1);
  nutRefreshDate(); nutLoadSafe();
});
document.getElementById('nutNextDay').addEventListener('click', () => {
  if (_nutDate >= nutTodayStr()) return;
  _nutDate = TZ.addDays(_nutDate, 1);
  nutRefreshDate(); nutLoadSafe();
});
function nutRefreshDate() {
  document.getElementById('nutDateLabel').textContent = nutDateLabel(_nutDate);
  document.getElementById('nutNextDay').disabled = _nutDate >= nutTodayStr();
}
// Si l'onglet reste ouvert après minuit (heure de Montréal), on suit le nouveau jour.
let _nutLastToday = nutTodayStr();
setInterval(() => {
  const t = nutTodayStr();
  if (t !== _nutLastToday) {
    const wasToday = _nutDate === _nutLastToday;
    _nutLastToday = t;
    if (wasToday && _nutInited) { _nutDate = t; nutRefreshDate(); nutLoadSafe(); }
  }
}, 60000);

// ── État du profil (chargement / erreur / prêt) ──
function nutSetProfileState(state, err) {
  _nutProfileState = state;
  const box = document.getElementById('nutProfileState');
  document.getElementById('nutProfileBtn').disabled = state !== 'ready';
  document.getElementById('nutProfSave').disabled = state !== 'ready';
  document.getElementById('nutWtSave').disabled = state !== 'ready';
  document.querySelector('.nut-ring-card').classList.toggle('is-loading', state !== 'ready');
  box.classList.toggle('error', state === 'error');
  if (state === 'loading') {
    box.hidden = false;
    box.innerHTML = '<span class="nut-spinner"></span><span>Chargement du profil… (modification bloquée)</span>';
  } else if (state === 'error') {
    box.hidden = false;
    box.innerHTML = '<span>Profil non chargé, rien n’a été modifié. ' + nutExplain(err) + '</span><button id="nutRetry">Réessayer</button>';
    box.querySelector('#nutRetry').addEventListener('click', () => nutLoadProfile());
  } else {
    box.hidden = true;
    box.innerHTML = '';
  }
}

// ── Init ──
async function initNutritionTab() {
  nutRefreshDate();
  document.getElementById('nutWtDate').value = nutTodayStr();
  document.getElementById('nutWtDate').max = nutTodayStr();
  nutRenderAll();
  await nutLoadProfile();
  await nutLoadSafe();
  nutLoadFoodShortcuts();
  nutLoadWeekly();
  NutData.subscribeNutrition(async () => {
    _nutLogs = await NutData.loadDailyLogs(_nutDate);
    nutRenderAll();
    nutLoadWeekly();
  });
}

// Message clair selon la cause (supabase-js réessaie déjà seul en cas de coupure).
function nutExplain(e) {
  const m = (e && e.message) || '';
  if (/not authenticated|jwt|session/i.test(m)) return 'Ta session a expiré. <a href="auth.html">Reconnecte-toi</a>.';
  if (!navigator.onLine || /fetch|network|load failed|timeout|abort/i.test(m)) return 'Vérifie ta connexion internet (un VPN peut bloquer Supabase).';
  return 'Détail : ' + nutEsc([e && e.code, m].filter(Boolean).join(' · ') || 'inconnu') + '.';
}

// Après une erreur, nouvel essai dès que le réseau ou l'app revient.
function nutRetryAfterError() {
  if (_nutProfileState === 'error' && !document.hidden) nutLoadProfile();
}
window.addEventListener('online', nutRetryAfterError);
document.addEventListener('visibilitychange', nutRetryAfterError);

async function nutLoadProfile() {
  nutSetProfileState('loading');
  try {
    const [profile, weighIns] = await Promise.all([
      NutData.loadProfile(),
      NutData.loadWeighIns(180).catch(e => { console.warn('weigh-ins', e); return []; }),
    ]);
    _nutWeighIns = weighIns;
    let p = profile;
    // Le profil est lu : ce qui suit n'est qu'une mise à jour. Si elle échoue, on garde le profil.
    try {
      // Une pesée plus récente que la dernière mise à jour du profil → elle devient le poids actuel.
      const last = weighIns[weighIns.length - 1];
      if (p && last && p.weight_updated_at && last.date > p.weight_updated_at) {
        await NutData.syncProfileWeight();
        p = await NutData.loadProfile() || p;
      }
      // Cible adaptative : traite les dimanches non encore calculés.
      if (p && NutData.isProfileComplete(p)) p = await NutData.runWeeklyAdaptiveCheck(p, weighIns) || p;
    } catch (e) { console.warn('mise à jour du profil', e); p = p || profile; }
    _nutProfile = p;
    nutSetProfileState('ready');
  } catch (e) {
    console.error('loadProfile failed', e);
    _nutProfile = null;
    nutSetProfileState('error', e);
    nutRecomputeTargets();
    return;
  }
  // Le profil est chargé : un souci d'affichage ne doit plus le faire passer pour « non chargé ».
  try {
    document.getElementById('nutLegacyBanner').hidden = !(_nutProfile && !('calorie_adjust_kcal' in _nutProfile)) && !NutData.isLegacySchema();
    nutRecomputeTargets();
    nutRenderWeight();
  } catch (e) { console.error('affichage du profil', e); }
  if (!_nutProfile) nutOpenProfileModal(true);
  else if (!NutData.isProfileComplete(_nutProfile)) nutOpenProfileModal(false);
}

// Journal du jour avec état d'erreur explicite + bouton Réessayer
async function nutLoadSafe() {
  try { await nutLoad(); }
  catch (e) {
    console.error('nutLoad failed', e);
    const c = document.getElementById('nutMeals');
    c.innerHTML = `<div class="nut-state error"><span>Journal alimentaire non chargé${e && e.message ? ' (' + nutEsc(e.message) + ')' : ''}.</span><button type="button" id="nutMealsRetry">Réessayer</button></div>`;
    document.getElementById('nutMealsRetry').addEventListener('click', () => nutLoadSafe());
  }
}

async function nutLoad() {
  const dateAtCall = _nutDate;
  const [logs, act] = await Promise.all([
    NutData.loadDailyLogs(dateAtCall),
    NutData.loadActivityKcal(dateAtCall),
  ]);
  if (dateAtCall !== _nutDate) return; // navigation rapide : on ignore une réponse périmée
  _nutLogs = logs;
  _actGymKcal = act.gym; _actRunKcal = act.run; _actSwimKcal = act.swim;
  nutRecomputeTargets();
  nutRenderMeals();
}

function nutRecomputeTargets() {
  _nutTargets = NutData.computeDailyTargets(_nutProfile, _actGymKcal + _actRunKcal + _actSwimKcal);
  nutRenderRing();
}

function nutTotals() {
  return _nutLogs.reduce((a, r) => {
    a.calories  += r.calories  || 0;
    a.protein_g += r.protein_g || 0;
    a.carbs_g   += r.carbs_g   || 0;
    a.fat_g     += r.fat_g     || 0;
    return a;
  }, { calories:0, protein_g:0, carbs_g:0, fat_g:0 });
}

// ── Ring + macros ──
const NUT_C = 314; // 2π×50, matches SVG stroke-dasharray
const NUT_ACT_LABEL = { sedentary:'sédentaire', light:'léger', moderate:'modéré', active:'actif', very_active:'très actif' };
const NUT_GOAL_LABEL = { lose:'perte', maintain:'maintien', gain:'prise' };
const NUT_SEX_LABEL = { male:'homme', female:'femme', other:'autre' };

function nutRenderAll() { nutRenderRing(); nutRenderMeals(); }

function nutRenderRing() {
  const t = nutTotals();
  const target = _nutTargets.calories;
  const consumed = Math.round(t.calories);
  const ready = _nutProfileState === 'ready' && target != null;
  const remaining = ready ? target - consumed : null;
  const pct = ready && target > 0 ? consumed / target : 0;

  const ringColor = pct > 1.05 ? 'var(--bad)' : pct > 0.9 ? 'var(--warn)' : 'var(--accent-gold)';
  const fill = document.getElementById('nutRingFill');
  fill.setAttribute('stroke-dashoffset', (NUT_C * (1 - Math.min(1, pct))).toFixed(2));
  fill.setAttribute('stroke', ringColor);

  countUp(document.getElementById('nutRingKcal'), consumed);
  // Jamais de « 2000 » par défaut : tant que le profil n'est pas chargé, on affiche —
  document.getElementById('nutStatTarget').textContent = ready ? nutInt(target) : '—';

  const remEl = document.getElementById('nutStatRemaining');
  document.getElementById('nutStatRemainingLabel').textContent = remaining != null && remaining < 0 ? 'Dépassé' : 'Restant';
  remEl.textContent = remaining == null ? '—' : nutInt(Math.abs(remaining));
  remEl.className = 'nut-ring-stat-val ' + (remaining == null ? '' : remaining < 0 ? 'bad' : remaining < 200 ? 'warn' : 'good');

  const tg = _nutTargets;
  const pPct = tg.protein_g > 0 ? Math.min(100, (t.protein_g/tg.protein_g)*100) : 0;
  const cPct = tg.carbs_g   > 0 ? Math.min(100, (t.carbs_g/tg.carbs_g)*100)   : 0;
  const fPct = tg.fat_g     > 0 ? Math.min(100, (t.fat_g/tg.fat_g)*100)       : 0;
  document.getElementById('nutMacroProtein').textContent = nutR(t.protein_g) + ' / ' + (tg.protein_g || '—') + ' g';
  document.getElementById('nutMacroCarbs').textContent   = nutR(t.carbs_g)   + ' / ' + (ready ? tg.carbs_g : '—') + ' g';
  document.getElementById('nutMacroFat').textContent     = nutR(t.fat_g)     + ' / ' + (ready ? tg.fat_g : '—') + ' g';
  document.getElementById('nutBarProtein').style.width = pPct + '%';
  document.getElementById('nutBarCarbs').style.width   = cPct + '%';
  document.getElementById('nutBarFat').style.width     = fPct + '%';

  nutRenderAdaptLine();
  nutRenderBreakdown();
}

function nutLastAdaptStep() {
  const h = _nutProfile && Array.isArray(_nutProfile.adaptive_history) ? _nutProfile.adaptive_history : [];
  return h.length ? h[h.length - 1] : null;
}

function nutRenderAdaptLine() {
  const el = document.getElementById('nutAdaptLine');
  if (!_nutProfile || _nutProfileState !== 'ready') { el.innerHTML = ''; return; }
  const target = _nutTargets.calories;
  let txt = '';
  if (target != null) {
    txt += `<div class="nut-current-target"><span>Cible en vigueur</span><b>${nutInt(target)} kcal</b><span>· protéines ${NutData.PROTEIN_FIXED_G} g fixes</span></div>`;
  }
  if ('calorie_adjust_kcal' in _nutProfile) {
    const adj = Number(_nutProfile.calorie_adjust_kcal) || 0;
    const { lastStep, lastChange } = NutData.lastAdaptiveChange(_nutProfile);
    const nextSun = TZ.addDays(NutData.lastSundayStr(), 7);
    txt += `<div style="margin-top:6px"><b>Cible adaptative</b> (objectif −${String(NutData.TARGET_LOSS_KG_WEEK).replace('.', ',')} kg/sem, ±${NutData.ADAPT_MAX_STEP_KCAL} kcal max) : ${adj >= 0 ? '+' : '−'}${Math.abs(adj)} kcal cumulés`;
    if (lastChange) txt += ` · dernier ajustement le <b>${TZ.fmtFr(lastChange.week_end, { weekday:'long', day:'numeric', month:'long' })}</b> (${lastChange.delta > 0 ? '+' : '−'}${Math.abs(lastChange.delta)} kcal)`;
    else if (lastStep) txt += ` · dernier calcul le ${TZ.fmtFr(lastStep.week_end, { day:'numeric', month:'long' })} : inchangé`;
    else txt += ` · aucun ajustement pour l’instant`;
    txt += ` · prochain calcul ${TZ.fmtFr(nextSun, { weekday:'long', day:'numeric', month:'long' })}</div>`;
  }
  el.innerHTML = txt;
}

// Cible recalculée en direct pendant la saisie (sans rien enregistrer)
function nutPreviewTarget(overrides) {
  const base = _nutProfile || {};
  const t = NutData.computeDailyTargets({ ...base, ...overrides }, _actGymKcal + _actRunKcal + _actSwimKcal);
  return t.calories;
}
function nutParseKg(v) { const n = parseFloat(String(v || '').replace(',', '.')); return Number.isFinite(n) ? n : null; }

function nutRenderBreakdown() {
  const body = document.getElementById('nutBreakdownBody');
  const bd = _nutTargets.breakdown;
  const p = _nutProfile;
  if (!bd || !p) {
    body.innerHTML = `<div class="nut-bd-note">${_nutProfileState === 'ready' ? 'Complète ton profil (poids, taille, âge) pour calculer ta cible.' : 'En attente du profil…'}</div>`;
    return;
  }
  const sexK = p.sex === 'male' ? '+ 5' : '− 161';
  const row = (l, v, cls='') => `<div class="nut-bd-row ${cls}"><span class="nut-bd-label">${l}</span><span class="nut-bd-val">${v}</span></div>`;
  const sign = n => (n >= 0 ? '+' : '−') + nutInt(Math.abs(n));
  let h = '';
  h += `<div class="nut-bd-sub">1 · Métabolisme de base</div>`;
  h += row(`BMR Mifflin-St Jeor (${NUT_SEX_LABEL[p.sex] || '—'})`, nutInt(bd.bmr) + ' kcal');
  h += `<div class="nut-bd-note">10 × ${nutKg(p.weight_kg)} kg + 6,25 × ${p.height_cm} cm − 5 × ${p.age} ans ${sexK}. Poids mis à jour ${p.weight_updated_at ? nutAgo(p.weight_updated_at) : '(date inconnue)'} → la cible suit chaque nouvelle pesée.</div>`;
  h += row(`× activité ${NUT_ACT_LABEL[p.activity_level] || ''} (${String(bd.multiplier).replace('.', ',')})`, nutInt(bd.tdee) + ' kcal');
  h += `<div class="nut-bd-sub">2 · Objectif & adaptation</div>`;
  h += row(`Objectif ${NUT_GOAL_LABEL[p.goal] || '—'}`, sign(bd.goalAdj) + ' kcal');
  if ('calorie_adjust_kcal' in p) {
    h += row('Ajustement adaptatif cumulé', sign(bd.adaptAdj) + ' kcal');
    const hist = Array.isArray(p.adaptive_history) ? p.adaptive_history.slice(-4).reverse() : [];
    if (hist.length) {
      hist.forEach(s => {
        h += `<div class="nut-bd-note"><b>${TZ.fmtFr(s.week_end, { day:'numeric', month:'short' })}</b> (${s.delta > 0 ? '+150' : s.delta < 0 ? '−150' : '±0'} kcal) — ${nutEsc(NutData.explainAdaptiveStep(s))}</div>`;
      });
    } else {
      h += `<div class="nut-bd-note">Premier calcul dimanche, à partir de la moyenne de tes pesées sur 7 jours. Règle : perte &gt; 1 kg/sem → +150 kcal ; perte &lt; 0,3 kg/sem → −150 kcal ; sinon inchangé.</div>`;
    }
  }
  h += `<div class="nut-bd-sub">3 · Sport du jour</div>`;
  const lose = p.goal === 'lose';
  const actRow = (label, kcal) => { if (kcal > 0) h += row(`${label}${lose ? ' (×50 %)' : ''}`, '+' + nutInt(lose ? Math.round(kcal*0.5) : kcal) + ' kcal'); };
  actRow('Musculation', _actGymKcal); actRow('Course', _actRunKcal); actRow('Natation', _actSwimKcal);
  if (!(_actGymKcal + _actRunKcal + _actSwimKcal)) h += `<div class="nut-bd-note">Aucune séance enregistrée ce jour.</div>`;
  if (bd.floored) h += `<div class="nut-bd-note">Plancher de sécurité appliqué : ${NutData.KCAL_FLOOR} kcal minimum.</div>`;
  h += row('Cible du jour', nutInt(_nutTargets.calories) + ' kcal', 'total');
  h += `<div class="nut-bd-note" style="margin-top:8px">Protéines fixes <b>${_nutTargets.protein_g} g</b> (${_nutTargets.protein_g*4} kcal) · lipides ${p.fat_target_g ? 'perso' : '25 %'} = ${_nutTargets.fat_g} g · glucides ${p.carbs_target_g ? 'perso' : '= le reste'} = ${_nutTargets.carbs_g} g.</div>`;
  body.innerHTML = h;
}

// ── Breakdown toggle ──
document.getElementById('nutBreakdownToggle').addEventListener('click', () => {
  document.getElementById('nutBreakdownBody').classList.toggle('show');
});

// ── Poids : mini-graphique + pesées ──
function nutWeightSvg(svgEl, weighIns, goalKg) {
  if (!svgEl) return;
  const pts = weighIns.slice(-60);
  if (pts.length < 1) { svgEl.innerHTML = ''; svgEl.style.display = 'none'; return; }
  svgEl.style.display = '';
  const W = 300, H = 70, padX = 4, padY = 8;
  const ys = pts.map(p => p.kg);
  let min = Math.min(...ys), max = Math.max(...ys);
  const showGoal = goalKg && goalKg >= min - 3 && goalKg <= max + 3;
  if (showGoal) { min = Math.min(min, goalKg); max = Math.max(max, goalKg); }
  if (max - min < 1) { min -= 0.5; max += 0.5; }
  const first = pts[0].date, span = Math.max(1, TZ.diffDays(first, pts[pts.length-1].date));
  const x = d => padX + (TZ.diffDays(first, d) / span) * (W - padX*2);
  const y = v => padY + (1 - (v - min) / (max - min)) * (H - padY*2);
  const cs = getComputedStyle(document.documentElement);
  const gold = cs.getPropertyValue('--accent-gold').trim() || '#6B93FF';
  const border = cs.getPropertyValue('--border').trim() || '#333';
  const good = cs.getPropertyValue('--good').trim() || '#3DD0FF';
  let html = '';
  if (showGoal) html += `<line x1="0" x2="${W}" y1="${y(goalKg).toFixed(1)}" y2="${y(goalKg).toFixed(1)}" stroke="${good}" stroke-width="1" stroke-dasharray="4 4" vector-effect="non-scaling-stroke" opacity="0.7"/>`;
  html += `<line x1="0" x2="${W}" y1="${H-1}" y2="${H-1}" stroke="${border}" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  if (pts.length > 1) {
    const line = pts.map(p => `${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ');
    html += `<polyline points="${line}" fill="none" stroke="${gold}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  }
  pts.forEach((p, i) => {
    const last = i === pts.length - 1;
    html += `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="${last ? 3.5 : 2}" fill="${gold}" vector-effect="non-scaling-stroke"/>`;
  });
  svgEl.innerHTML = html;
  svgEl.dataset.scrub = JSON.stringify(pts.map(p => ({ x: x(p.date), y: y(p.kg),
    t: `${TZ.fmtFr(p.date, { day: 'numeric', month: 'short' })} · ${nutKg(p.kg)} kg` })));
}

function nutWeightHistHtml(weighIns, withDelete) {
  if (!weighIns.length) return '<div class="nut-wt-empty">Aucune pesée enregistrée.</div>';
  return weighIns.slice().reverse().slice(0, 30).map(w => `
    <div class="nut-wt-row">
      <span class="nut-wt-row-date">${TZ.fmtFr(w.date, { weekday:'short', day:'numeric', month:'short', year:'numeric' })}</span>
      <span class="nut-wt-row-kg">${nutKg(w.kg)} kg</span>
      ${withDelete ? `<button class="nut-entry-del" data-wt-del="${w.date}" aria-label="Supprimer">×</button>` : ''}
    </div>`).join('');
}

function nutRenderWeight() {
  const p = _nutProfile;
  const last = _nutWeighIns[_nutWeighIns.length - 1] || null;
  const cur = p && p.weight_kg != null ? Number(p.weight_kg) : (last ? last.kg : null);
  const updated = (p && p.weight_updated_at) || (last && p && last.kg === Number(p.weight_kg) ? last.date : null);
  document.getElementById('nutWtVal').innerHTML = nutKg(cur) + '<small>kg</small>';
  const upEl = document.getElementById('nutWtUpdated');
  upEl.textContent = updated ? 'Mis à jour ' + nutAgo(updated) : (cur != null ? 'Date inconnue' : 'Aucune pesée');
  upEl.classList.toggle('stale', !!updated && TZ.diffDays(updated, nutTodayStr()) > 7);

  // Variation sur ~7 jours
  const dEl = document.getElementById('nutWtDelta');
  dEl.className = 'nut-wt-delta'; dEl.textContent = '';
  if (last) {
    const ref = _nutWeighIns.filter(w => w.date <= TZ.addDays(last.date, -7)).pop();
    if (ref) {
      const d = last.kg - ref.kg;
      dEl.textContent = (d > 0 ? '+' : d < 0 ? '−' : '±') + nutKg(Math.abs(d)) + ' kg / 7 j';
      if (d) dEl.classList.add(d < 0 ? 'down' : 'up'); // classList.add('') plante sur Safari (poids identique)
    }
  }
  const goal = (p && p.goal_weight_kg) || NutData.DEFAULT_GOAL_WEIGHT_KG;
  nutWeightSvg(document.getElementById('nutWtSvg'), _nutWeighIns, goal);
  const hist = document.getElementById('nutWtHist');
  hist.innerHTML = nutWeightHistHtml(_nutWeighIns, true);
  hist.querySelectorAll('[data-wt-del]').forEach(btn => btn.addEventListener('click', async () => {
    if (_nutProfileState !== 'ready') return;
    if (!confirm('Supprimer la pesée du ' + TZ.fmtFr(btn.dataset.wtDel, { day:'numeric', month:'long' }) + ' ?')) return;
    try {
      await NutData.deleteWeighIn(btn.dataset.wtDel);
      await nutAfterWeightChange();
    } catch (e) { console.error(e); nutToast('Suppression impossible.'); }
  }));
  if (!document.getElementById('nutWtInput').value && cur != null) document.getElementById('nutWtInput').placeholder = nutKg(cur) + ' kg';
}

async function nutAfterWeightChange() {
  _nutWeighIns = await NutData.loadWeighIns(180);
  _nutProfile = await NutData.loadProfile();
  nutRecomputeTargets();
  nutRenderWeight();
}

document.getElementById('nutWtInput').addEventListener('input', () => {
  const out = document.getElementById('nutWtLive');
  const kg = nutParseKg(document.getElementById('nutWtInput').value);
  if (_nutProfileState !== 'ready' || !_nutProfile || kg == null) { out.innerHTML = ''; return; }
  if (kg < 30 || kg > 300) { out.innerHTML = '<span style="color:var(--bad)">Poids entre 30 et 300 kg.</span>'; return; }
  const t = nutPreviewTarget({ weight_kg: kg });
  out.innerHTML = t != null ? `Avec ${nutKg(kg)} kg → nouvelle cible <b>${nutInt(t)} kcal</b> (actuelle ${nutInt(_nutTargets.calories)})` : '';
});
document.getElementById('nutWtSave').addEventListener('click', async () => {
  if (_nutProfileState !== 'ready') { nutToast('Profil en cours de chargement…'); return; }
  const kg = parseFloat(String(document.getElementById('nutWtInput').value).replace(',', '.'));
  const date = document.getElementById('nutWtDate').value || nutTodayStr();
  if (!kg || kg < 30 || kg > 300) { document.getElementById('nutWtLive').innerHTML = '<span style="color:var(--bad)">Entre un poids valide entre 30 et 300 kg.</span>'; document.getElementById('nutWtInput').focus(); return; }
  if (date > nutTodayStr()) { nutToast('Date dans le futur.'); return; }
  const btn = document.getElementById('nutWtSave');
  btn.disabled = true;
  try {
    await NutData.logWeighIn(date, kg);
    document.getElementById('nutWtInput').value = '';
    document.getElementById('nutWtLive').innerHTML = '';
    await nutAfterWeightChange();
    window.haptic && window.haptic('success');
    nutToast('Pesée enregistrée · cible recalculée : ' + nutInt(_nutTargets.calories) + ' kcal');
  } catch (e) {
    console.error(e); nutToast('Erreur : pesée non enregistrée.');
  } finally { btn.disabled = _nutProfileState !== 'ready'; }
});

// ── Meal slots ──
const NUT_MEALS = [
  { key:'breakfast', icon:'🌅', label:'Déjeuner' },
  { key:'lunch',     icon:'🍽️', label:'Dîner'    },
  { key:'dinner',    icon:'🍳', label:'Souper'   },
  { key:'snacks',    icon:'🍎', label:'Collations' },
];

function nutRenderMeals() {
  const container = document.getElementById('nutMeals');
  const openKeys = new Set();
  container.querySelectorAll('.nut-meal.open').forEach(el => openKeys.add(el.dataset.meal));

  container.innerHTML = '';
  NUT_MEALS.forEach(mt => {
    const entries = _nutLogs.filter(l => l.meal_type === mt.key);
    const mKcal = entries.reduce((s, e) => s + (e.calories||0), 0);
    const isOpen = openKeys.size === 0 || openKeys.has(mt.key);

    const el = document.createElement('div');
    el.className = 'nut-meal' + (isOpen ? ' open' : '');
    el.dataset.meal = mt.key;

    const entriesHtml = entries.map(e => `
      <div class="nut-entry">
        <div class="nut-entry-info">
          <div class="nut-entry-name">${nutEsc(e.custom_name||'—')}</div>
          <div class="nut-entry-meta">${nutR(e.quantity_g)} g · P${nutR(e.protein_g)}g · G${nutR(e.carbs_g)}g · L${nutR(e.fat_g)}g</div>
        </div>
        <span class="nut-entry-kcal">${Math.round(e.calories||0)}</span>
        <button class="nut-entry-del" data-log-id="${e.id}" aria-label="Supprimer">×</button>
      </div>`).join('');

    el.innerHTML = `
      <div class="nut-meal-header">
        <span class="nut-meal-icon">${mt.icon}</span>
        <div class="nut-meal-info">
          <div class="nut-meal-name">${mt.label}</div>
          <div class="nut-meal-sub">${entries.length ? Math.round(mKcal)+' kcal · '+entries.length+' aliment'+(entries.length!==1?'s':'') : 'Rien pour l’instant'}</div>
        </div>
        <span class="nut-meal-caret">▾</span>
      </div>
      <div class="nut-meal-body">
        ${entriesHtml}
        <div class="nut-add-panel">
          <button class="nut-add-food-btn" data-meal="${mt.key}">
            <span style="font-size:17px;line-height:1;margin-right:2px">+</span> Ajouter un aliment
          </button>
          <div class="nut-food-picker" id="nutPicker_${mt.key}">
            <div class="nut-food-search-wrap">
              <input type="text" class="nut-food-search-input" placeholder="Rechercher (base locale + Open Food Facts)…" data-meal="${mt.key}" autocomplete="off" spellcheck="false">
              <div class="nut-food-dropdown" id="nutDrop_${mt.key}"></div>
            </div>
            <div class="nut-portion-row with-star" id="nutPortionRow_${mt.key}" style="display:none">
              <div class="nut-portion-preview" id="nutPortionPreview_${mt.key}"><strong>—</strong>0 kcal</div>
              <input type="number" class="nut-portion-input" id="nutPortionInput_${mt.key}" value="100" min="1" step="5" inputmode="decimal">
              <span class="nut-portion-unit">g</span>
              <button class="nut-star" id="nutPickStar_${mt.key}" data-meal="${mt.key}" aria-label="Favori">☆</button>
            </div>
            <div class="nut-picker-actions">
              <button class="nut-picker-cancel" data-meal="${mt.key}">Annuler</button>
              <button class="nut-picker-confirm" data-meal="${mt.key}" id="nutConfirm_${mt.key}" disabled>Ajouter</button>
            </div>
          </div>
        </div>
      </div>`;
    container.appendChild(el);
  });

  container.querySelectorAll('.nut-meal-header').forEach(hdr => {
    hdr.addEventListener('click', e => {
      if (e.target.closest('.nut-add-panel')) return;
      hdr.closest('.nut-meal').classList.toggle('open');
    });
  });

  container.querySelectorAll('.nut-entry-del').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      await NutData.deleteMealLog(btn.dataset.logId);
      _nutLogs = await NutData.loadDailyLogs(_nutDate);
      nutRenderAll(); nutLoadFoodShortcuts(); nutLoadWeekly();
    });
  });

  container.querySelectorAll('.nut-add-food-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const meal = btn.dataset.meal;
      const picker = document.getElementById('nutPicker_' + meal);
      const wasOpen = picker.classList.contains('show');
      document.querySelectorAll('.nut-food-picker.show').forEach(p => p.classList.remove('show'));
      if (!wasOpen) {
        picker.classList.add('show');
        picker.querySelector('.nut-food-search-input').focus();
        _nutPickerMeal = meal;
        _nutPickerFood = null;
      }
    });
  });

  container.querySelectorAll('.nut-food-search-input').forEach(inp => {
    let _t = null;
    inp.addEventListener('input', () => { clearTimeout(_t); _t = setTimeout(() => nutDoSearch(inp), 350); });
    inp.addEventListener('focus', () => nutDoSearch(inp));
  });

  container.querySelectorAll('.nut-picker-cancel').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      nutResetPicker(btn.dataset.meal);
      _nutPickerFood = null; _nutPickerMeal = null;
    });
  });

  container.querySelectorAll('.nut-star[id^="nutPickStar_"]').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      if (!_nutPickerFood || !_nutPickerFood.id) return;
      await nutToggleFav(_nutPickerFood);
      nutPaintStar(btn, _nutPickerFood.id);
    });
  });

  container.querySelectorAll('.nut-picker-confirm').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      if (!_nutPickerFood) return;
      const meal = btn.dataset.meal;
      const portion = parseFloat(String(document.getElementById('nutPortionInput_' + meal).value).replace(',', '.'));
      if (!portion || portion <= 0) { nutToast('Quantité invalide (en g).'); document.getElementById('nutPortionInput_' + meal).focus(); return; }
      btn.disabled = true;
      const added = _nutPickerFood;
      try {
        await NutData.addMealLog(NutData.mealLogFields(added, portion, _nutDate, meal));
      } catch (err) { console.error(err); nutToast('Ajout impossible : ' + (err.message || 'erreur réseau') + ' — réessaie.'); btn.disabled = false; return; }
      window.haptic && window.haptic('success');
      nutToast('✓ ' + added.name + ' ajouté · ' + Math.round((Number(added.calories_per_100g) || 0) * portion / 100) + ' kcal');
      nutResetPicker(meal);
      _nutPickerFood = null; _nutPickerMeal = null;
      _nutLogs = await NutData.loadDailyLogs(_nutDate);
      nutRenderAll(); nutLoadFoodShortcuts(); nutLoadWeekly();
    });
  });
}

function nutResetPicker(meal) {
  const picker = document.getElementById('nutPicker_' + meal);
  if (!picker) return;
  picker.classList.remove('show');
  const inp = picker.querySelector('.nut-food-search-input');
  if (inp) inp.value = '';
  const drop = document.getElementById('nutDrop_' + meal);
  if (drop) { drop.classList.remove('show'); drop.innerHTML = ''; }
  const row = document.getElementById('nutPortionRow_' + meal);
  if (row) row.style.display = 'none';
  const confirm = document.getElementById('nutConfirm_' + meal);
  if (confirm) confirm.disabled = true;
}

function nutFoodOptHtml(food, tag) {
  const portion = food.default_portion_g || 100;
  const portionKcal = Math.round((food.calories_per_100g||0) * portion / 100);
  const zero = Number(food.calories_per_100g) < 5 ? '<span class="nut-food-tag zero">0 KCAL</span>' : '';
  const tagHtml = tag === 'off' ? '<span class="nut-food-tag off">OFF</span>'
    : food.is_custom ? `<span class="nut-food-tag custom">${food.source === 'openfoodfacts' ? 'OFF' : 'PERSO'}</span>` : '';
  const fav = food.id && _nutFavIds.has(food.id) ? '★ ' : '';
  return `
    <div class="nut-food-opt-left">
      <div class="nut-food-opt-name">${fav}${nutEsc(food.name)}${tagHtml}${zero}</div>
      <div class="nut-food-opt-meta">${nutR(food.calories_per_100g, food.calories_per_100g < 10 ? 1 : 0)} kcal · P${food.protein_g}g · G${food.carbs_g}g · L${food.fat_g}g / 100 g</div>
    </div>
    <span class="nut-food-opt-kcal">${portion} g → ${portionKcal}</span>`;
}

// Ligne de résultat : clic = sélectionner ; ☆ = favori (import OFF si besoin)
function nutMakeOpt(food, meal, tag) {
  const opt = document.createElement('div');
  opt.className = 'nut-food-opt';
  opt.setAttribute('role', 'option');
  opt.tabIndex = 0;
  opt.innerHTML = nutFoodOptHtml(food, tag);
  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'nut-food-opt-star';
  const paint = () => {
    const on = !!food.id && _nutFavIds.has(food.id);
    star.textContent = on ? '★' : '☆'; star.classList.toggle('on', on);
    star.setAttribute('aria-label', (on ? 'Retirer des favoris : ' : 'Ajouter aux favoris : ') + food.name);
  };
  paint();
  star.addEventListener('click', async e => {
    e.stopPropagation();
    try {
      if (!food.id && tag === 'off') Object.assign(food, await NutData.importOffFood(food));
      await nutToggleFav(food);
      paint();
    } catch (err) { console.error(err); nutToast('Favori impossible : ' + (err.message || err)); }
  });
  opt.appendChild(star);
  const choose = async () => {
    if (tag === 'off' && !food.id) {
      opt.style.opacity = '0.5';
      try { Object.assign(food, await NutData.importOffFood(food)); }
      catch (err) { console.error(err); nutToast('Import impossible : ' + (err.message || err)); opt.style.opacity = ''; return; }
    }
    nutSelectFood(food, meal);
  };
  opt.addEventListener('click', e => { e.stopPropagation(); choose(); });
  opt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); choose(); } });
  return opt;
}

function nutSectionHead(drop, text) {
  const h = document.createElement('div');
  h.className = 'nut-food-section-head';
  h.textContent = text;
  drop.appendChild(h);
  return h;
}

// Champ vide : Favoris puis Most used
function nutShowShortcutsInDrop(inp) {
  const meal = inp.dataset.meal;
  const drop = document.getElementById('nutDrop_' + meal);
  drop.innerHTML = '';
  const most = _nutRecents.filter(r => !_nutFavIds.has(r.id));
  if (!_nutFavs.length && !most.length) { drop.classList.remove('show'); return; }
  if (_nutFavs.length) { nutSectionHead(drop, '★ Favoris'); _nutFavs.forEach(f => drop.appendChild(nutMakeOpt(f, meal))); }
  if (most.length) { nutSectionHead(drop, 'Most used'); most.slice(0, 8).forEach(f => drop.appendChild(nutMakeOpt(f, meal))); }
  drop.classList.add('show');
}

async function nutDoSearch(inp) {
  const meal = inp.dataset.meal;
  const q = inp.value.trim();
  const drop = document.getElementById('nutDrop_' + meal);
  if (!q) { nutShowShortcutsInDrop(inp); return; }

  let results = [], localErr = null;
  try { results = await NutData.loadFoods(q, 8); } catch (e) { console.error(e); localErr = e; }
  if (inp.value.trim() !== q) return; // réponse périmée
  drop.innerHTML = '';

  // 1. Favoris correspondant à la recherche, en haut
  const ql = q.toLowerCase();
  const favHits = _nutFavs.filter(f => (f.name || '').toLowerCase().includes(ql));
  const favIds = new Set(favHits.map(f => f.id));
  if (favHits.length) { nutSectionHead(drop, '★ Favoris'); favHits.forEach(f => drop.appendChild(nutMakeOpt(f, meal))); }

  // 2. Base locale
  const local = results.filter(f => !favIds.has(f.id));
  if (local.length) {
    nutSectionHead(drop, 'Base locale');
    local.forEach(food => drop.appendChild(nutMakeOpt(food, meal)));
  } else if (!favHits.length) {
    drop.insertAdjacentHTML('beforeend', `<div style="padding:10px 12px;font-size:12px;color:var(--text-tertiary)">${localErr ? 'Base locale indisponible.' : 'Rien dans la base locale.'}</div>`);
  }

  // 3. Open Food Facts : lancé automatiquement (produits de marque)
  const offRow = document.createElement('div');
  offRow.className = 'nut-food-custom-row nut-food-off-row';
  drop.appendChild(offRow);

  const cr = document.createElement('div');
  cr.className = 'nut-food-custom-row';
  cr.innerHTML = `<span style="font-size:15px;line-height:1">+</span> Créer « <strong>${nutEsc(q)}</strong> » (aliment perso, 0 kcal accepté)`;
  cr.addEventListener('click', () => {
    drop.classList.remove('show');
    document.getElementById('nutCfName').value = q;
    document.getElementById('nutCfErr').textContent = '';
    document.getElementById('nutCustomFoodModalBg').dataset.meal = meal;
    document.getElementById('nutCustomFoodModalBg').classList.add('show');
  });
  drop.appendChild(cr);
  drop.classList.add('show');

  if (q.length >= 2) nutSearchOff(q, meal, offRow, inp);
  else offRow.remove();
}

async function nutSearchOff(q, meal, rowEl, inp) {
  rowEl.innerHTML = '<span class="nut-spinner"></span> Recherche sur Open Food Facts…';
  let items = [];
  try { items = await NutData.searchOpenFoodFacts(q, 10); }
  catch (e) {
    console.error(e);
    if (inp && inp.value.trim() !== q) return;
    rowEl.innerHTML = 'Open Food Facts ne répond pas. <u>Réessayer</u>';
    rowEl.onclick = ev => { ev.stopPropagation(); rowEl.onclick = null; nutSearchOff(q, meal, rowEl, inp); };
    return;
  }
  if (inp && inp.value.trim() !== q) return; // l'utilisateur a continué à taper
  const frag = document.createDocumentFragment();
  const head = document.createElement('div');
  head.className = 'nut-food-section-head';
  head.textContent = items.length ? `Open Food Facts · ${items.length} produit${items.length > 1 ? 's' : ''} (pour 100 g)` : 'Open Food Facts : aucun résultat';
  frag.appendChild(head);
  items.forEach(item => {
    const tmp = document.createElement('div');
    tmp.appendChild(nutMakeOpt(item, meal, 'off'));
    frag.appendChild(tmp.firstChild);
  });
  rowEl.replaceWith(frag);
}

function nutSelectFood(food, meal) {
  _nutPickerFood = food;
  _nutPickerMeal = meal;
  document.getElementById('nutDrop_' + meal).classList.remove('show');

  const portionInput = document.getElementById('nutPortionInput_' + meal);
  portionInput.value = food.last_qty_g || food.default_portion_g || 100;
  document.getElementById('nutPortionRow_' + meal).style.display = 'grid';
  document.getElementById('nutConfirm_' + meal).disabled = false;
  const star = document.getElementById('nutPickStar_' + meal);
  if (star) { star.style.display = food.id ? '' : 'none'; nutPaintStar(star, food.id); }

  nutUpdatePreview(meal);
  portionInput.oninput = () => nutUpdatePreview(meal);
}

function nutUpdatePreview(meal) {
  const inp = document.getElementById('nutPortionInput_' + meal);
  const prev = document.getElementById('nutPortionPreview_' + meal);
  if (!_nutPickerFood || !prev || !inp) return;
  const portion = parseFloat(inp.value) || 100;
  const kcal = Math.round((_nutPickerFood.calories_per_100g||0) * portion / 100);
  prev.innerHTML = `<strong>${nutEsc(_nutPickerFood.name)}</strong>${kcal} kcal · ${portion} g`;
}

document.addEventListener('click', e => {
  if (!e.target.closest('.nut-food-search-wrap') && !e.target.closest('.nut-add-food-btn')) {
    document.querySelectorAll('.nut-food-dropdown.show').forEach(d => d.classList.remove('show'));
  }
});

// ── Favoris & récents (ajout en 2 clics) ──
function nutPaintStar(btn, foodId) {
  const on = !!foodId && _nutFavIds.has(foodId);
  btn.textContent = on ? '★' : '☆';
  btn.classList.toggle('on', on);
}

async function nutToggleFav(food) {
  if (!food || !food.id) return;
  const on = !_nutFavIds.has(food.id);
  try {
    await NutData.setFavorite(food.id, on);
    if (on) { _nutFavIds.add(food.id); _nutFavs.unshift(food); }
    else { _nutFavIds.delete(food.id); _nutFavs = _nutFavs.filter(f => f.id !== food.id); }
    nutRenderShortcuts();
    nutToast(on ? '★ Ajouté aux favoris' : 'Retiré des favoris');
  } catch (e) {
    console.error(e);
    nutToast('Favoris indisponibles (migration Supabase à exécuter).');
  }
}

async function nutLoadFoodShortcuts() {
  const [favs, recents] = await Promise.all([
    NutData.loadFavoriteFoods().catch(e => { console.warn(e); return []; }),
    NutData.getTopUsedFoods(12).catch(e => { console.warn(e); return []; })
      .then(top => top.length ? top : NutData.loadRecentFoods(10).catch(() => [])),
  ]);
  _nutFavs = favs; _nutFavIds = new Set(favs.map(f => f.id));
  _nutRecents = recents;
  nutRenderShortcuts();
  if (NutData.isLegacySchema()) document.getElementById('nutLegacyBanner').hidden = false;
}

function nutChipHtml(f) {
  const portion = f.last_qty_g || f.default_portion_g || 100;
  const kcal = Math.round((f.calories_per_100g||0) * portion / 100);
  return `<button class="nut-fav-chip${_nutFavIds.has(f.id) ? ' fav' : ''}" data-food-id="${f.id}">${nutEsc(f.name)}<span class="nut-fav-kcal">${kcal}</span></button>`;
}

function nutRenderShortcuts() {
  const favEl = document.getElementById('nutFavs');
  const recEl = document.getElementById('nutRecents');
  const recentById = Object.fromEntries(_nutRecents.map(r => [r.id, r]));
  favEl.innerHTML = _nutFavs.length
    ? _nutFavs.map(f => nutChipHtml(recentById[f.id] || f)).join('')
    : '<span class="nut-favs-empty">Touche ☆ sur un aliment pour l’ajouter ici.</span>';
  const recOnly = _nutRecents.filter(r => !_nutFavIds.has(r.id));
  recEl.innerHTML = recOnly.length
    ? recOnly.map(nutChipHtml).join('')
    : '<span class="nut-favs-empty">' + (_nutRecents.length ? 'Tous tes aliments fréquents sont en favoris.' : 'Tes aliments les plus utilisés apparaîtront ici.') + '</span>';
  const all = [..._nutFavs, ..._nutRecents];
  [favEl, recEl].forEach(el => el.querySelectorAll('.nut-fav-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const food = recentById[btn.dataset.foodId] || all.find(f => f.id === btn.dataset.foodId);
      if (food) nutOpenQuickAdd(food);
    });
  }));
}

let _nutQaFood = null, _nutQaMealVal = 'snacks';
function nutOpenQuickAdd(food) {
  _nutQaFood = food;
  _nutQaMealVal = nutDefaultMeal();
  document.getElementById('nutQaName').textContent = food.name;
  document.getElementById('nutQaMeta').textContent = `${nutR(food.calories_per_100g, food.calories_per_100g < 10 ? 1 : 0)} kcal · P${food.protein_g}g · G${food.carbs_g}g · L${food.fat_g}g / 100 g` + (_nutDate !== nutTodayStr() ? ' · ' + nutFmtDate(_nutDate) : '');
  document.getElementById('nutQaPortion').value = food.last_qty_g || food.default_portion_g || 100;
  nutSegActive('nutQaMeal', _nutQaMealVal);
  nutPaintStar(document.getElementById('nutQaStar'), food.id);
  nutQaPreview();
  document.getElementById('nutQaBg').classList.add('show');
}
function nutQaPreview() {
  if (!_nutQaFood) return;
  const g = parseFloat(document.getElementById('nutQaPortion').value) || 0;
  document.getElementById('nutQaKcal').innerHTML = Math.round((_nutQaFood.calories_per_100g||0) * g / 100) + ' <small>kcal</small>';
}
document.getElementById('nutQaPortion').addEventListener('input', nutQaPreview);
document.getElementById('nutQaMeal').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
  _nutQaMealVal = b.dataset.v; nutSegActive('nutQaMeal', _nutQaMealVal);
}));
document.getElementById('nutQaStar').addEventListener('click', async () => {
  await nutToggleFav(_nutQaFood);
  nutPaintStar(document.getElementById('nutQaStar'), _nutQaFood && _nutQaFood.id);
});
document.getElementById('nutQaCancel').addEventListener('click', () => document.getElementById('nutQaBg').classList.remove('show'));
document.getElementById('nutQaBg').addEventListener('click', e => { if (e.target.id === 'nutQaBg') e.target.classList.remove('show'); });
document.getElementById('nutQaAdd').addEventListener('click', async () => {
  if (!_nutQaFood) return;
  const g = parseFloat(document.getElementById('nutQaPortion').value);
  if (!g || g <= 0) { nutToast('Portion invalide.'); return; }
  const btn = document.getElementById('nutQaAdd');
  btn.disabled = true;
  try {
    await NutData.addMealLog(NutData.mealLogFields(_nutQaFood, g, _nutDate, _nutQaMealVal));
    document.getElementById('nutQaBg').classList.remove('show');
    window.haptic && window.haptic('success');
    const meal = NUT_MEALS.find(m => m.key === _nutQaMealVal);
    nutToast(`${_nutQaFood.name} ajouté · ${meal ? meal.label : ''}`);
    _nutLogs = await NutData.loadDailyLogs(_nutDate);
    nutRenderAll(); nutLoadFoodShortcuts(); nutLoadWeekly();
  } catch (e) { console.error(e); nutToast('Ajout impossible.'); }
  finally { btn.disabled = false; }
});

// ── Weekly summary ──
let _nutWeeklyReq = 0;
async function nutLoadWeekly() {
  const req = ++_nutWeeklyReq;
  const weekStart = TZ.mondayOf(_nutDate);
  const recapEl = document.getElementById('nutWeeklyRecap');
  // Récap complet (poids début/fin, moyennes, habitudes par jour, projection 90 kg)
  NutData.loadWeekRecap(weekStart).then(r => {
    if (req !== _nutWeeklyReq || !recapEl) return;
    recapEl.innerHTML = wkHtml(r, _nutProfileState === 'ready' ? _nutProfile : null);
  }).catch(e => {
    console.error('weekly recap', e);
    if (req !== _nutWeeklyReq || !recapEl) return;
    recapEl.innerHTML = '<div class="nut-state error"><span>Résumé de la semaine non chargé.</span><button type="button">Réessayer</button></div>';
    recapEl.querySelector('button').addEventListener('click', () => nutLoadWeekly());
  });
  let days;
  try { days = await NutData.loadWeeklyTotals(weekStart); }
  catch (e) { console.error('weekly totals', e); return; }
  if (req !== _nutWeeklyReq) return;
  const target = _nutTargets.calories || 0;
  const todayStr = nutTodayStr();

  const DAY_LABELS = ['L','M','M','J','V','S','D'];
  const daysEl = document.getElementById('nutWeeklyDays');
  if (daysEl) {
    daysEl.innerHTML = days.map((d, i) => {
      const isToday = d.date === todayStr;
      return `<div><span class="nut-weekly-day-label">${DAY_LABELS[i]}</span><span class="nut-weekly-day-kcal${isToday?' today':''}">${d.calories>0?Math.round(d.calories):'—'}</span></div>`;
    }).join('');
  }

  const svg = document.getElementById('nutWeeklySvg');
  if (svg) {
    const W=300, H=80, pad=6;
    const maxV = Math.max(target*1.2, ...days.map(d=>d.calories), 1);
    const colW = (W-pad*2)/7;
    const bW = colW * 0.6;
    const ty = H - pad - (target/maxV)*(H-pad*2);
    const cs = getComputedStyle(document.documentElement);
    const clrBorder = cs.getPropertyValue('--border').trim();
    const clrBad = cs.getPropertyValue('--bad').trim();
    const clrGold = cs.getPropertyValue('--accent-gold').trim();
    const clrInfo = cs.getPropertyValue('--info').trim();
    let html = target ? `<line stroke="${clrBorder}" stroke-width="1" stroke-dasharray="3 3" x1="0" x2="${W}" y1="${ty.toFixed(1)}" y2="${ty.toFixed(1)}"/>` : '';
    days.forEach((d, i) => {
      const x = pad + i*colW + (colW-bW)/2;
      const h = d.calories>0 ? (d.calories/maxV)*(H-pad*2) : 2;
      const y = H - pad - h;
      const over = target && d.calories > target*1.1;
      const hit  = target && d.calories >= target*0.85 && d.calories <= target*1.1;
      const empty = d.calories === 0;
      const color = empty ? clrBorder : over ? clrBad : hit ? clrGold : clrInfo;
      html += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bW.toFixed(1)}" height="${Math.max(2,h).toFixed(1)}" rx="2" fill="${color}"/>`;
    });
    svg.innerHTML = html;
  }

  const logged = days.filter(d => d.calories > 0);
  const avg = (arr, key) => arr.length ? Math.round(arr.reduce((s,d)=>s+(d[key]||0),0)/arr.length) : 0;
  const avgK = avg(logged,'calories'), avgP = avg(logged,'protein_g'), avgC = avg(logged,'carbs_g'), avgF = avg(logged,'fat_g');
  const avgEl = document.getElementById('nutWeeklyAvg');
  if (avgEl) {
    avgEl.innerHTML = `
      <div><span class="nut-weekly-avg-label">Moy. kcal</span><span class="nut-weekly-avg-val">${avgK||'—'}</span></div>
      <div><span class="nut-weekly-avg-label">Protéines</span><span class="nut-weekly-avg-val">${avgP?avgP+'g':'—'}</span></div>
      <div><span class="nut-weekly-avg-label">Glucides</span><span class="nut-weekly-avg-val">${avgC?avgC+'g':'—'}</span></div>
      <div><span class="nut-weekly-avg-label">Lipides</span><span class="nut-weekly-avg-val">${avgF?avgF+'g':'—'}</span></div>`;
  }
}

// ── Profile modal ──
// Bug corrigé : la modale ne s'ouvre (et n'enregistre) que lorsque le profil
// Supabase est réellement chargé. Plus aucune valeur par défaut (70 kg / 170 cm)
// ne peut écraser le vrai profil.
function nutOpenProfileModal(required = false) {
  if (_nutProfileState !== 'ready') { nutToast('Profil en cours de chargement…'); return; }
  document.getElementById('nutProfCancel').style.display = required ? 'none' : '';
  const p = _nutProfile;
  document.getElementById('nutProfWeight').value   = p?.weight_kg   ?? '';
  document.getElementById('nutProfHeight').value   = p?.height_cm   ?? '';
  document.getElementById('nutProfAge').value      = p?.age         ?? '';
  document.getElementById('nutProfActivity').value = p?.activity_level || 'moderate';
  document.getElementById('nutProfCarbs').value    = p?.carbs_target_g || '';
  document.getElementById('nutProfFat').value      = p?.fat_target_g   || '';
  _nutProfSexVal  = p?.sex  || 'male';
  _nutProfGoalVal = p?.goal || 'maintain';
  document.getElementById('nutProfWeightDate').textContent = p?.weight_updated_at
    ? TZ.fmtFr(p.weight_updated_at, { day:'numeric', month:'long', year:'numeric' }) + ' (' + nutAgo(p.weight_updated_at) + ')'
    : (p?.weight_kg ? 'Date inconnue' : '—');
  nutWeightSvg(document.getElementById('nutProfWtSvg'), _nutWeighIns, p?.goal_weight_kg || NutData.DEFAULT_GOAL_WEIGHT_KG);
  document.getElementById('nutProfWtHist').innerHTML = nutWeightHistHtml(_nutWeighIns, false);
  nutSegActive('nutProfSex', _nutProfSexVal);
  nutSegActive('nutProfGoal', _nutProfGoalVal);
  document.getElementById('nutProfErr').textContent = '';
  nutProfLivePreview();
  document.getElementById('nutProfileModalBg').classList.add('show');
}

function nutProfFormFields() {
  return {
    weight_kg: nutParseKg(document.getElementById('nutProfWeight').value),
    height_cm: parseFloat(document.getElementById('nutProfHeight').value) || null,
    age: parseInt(document.getElementById('nutProfAge').value, 10) || null,
    sex: _nutProfSexVal,
    activity_level: document.getElementById('nutProfActivity').value,
    goal: _nutProfGoalVal,
  };
}
function nutProfLivePreview() {
  const out = document.getElementById('nutProfLive');
  if (!out) return;
  const f = nutProfFormFields();
  if (!f.weight_kg || !f.height_cm || !f.age) { out.innerHTML = 'Renseigne poids, taille et âge pour voir ta cible.'; return; }
  const t = nutPreviewTarget(f);
  out.innerHTML = t != null ? `Cible calculée : <b>${nutInt(t)} kcal</b> · protéines ${NutData.PROTEIN_FIXED_G} g` : '';
}
['nutProfWeight','nutProfHeight','nutProfAge','nutProfActivity'].forEach(id => {
  document.getElementById(id).addEventListener('input', nutProfLivePreview);
  document.getElementById(id).addEventListener('change', nutProfLivePreview);
});

function nutSegActive(id, val) {
  document.getElementById(id).querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.v === val));
}

document.getElementById('nutProfSex').querySelectorAll('button').forEach(b => {
  b.addEventListener('click', () => { _nutProfSexVal = b.dataset.v; nutSegActive('nutProfSex', _nutProfSexVal); nutProfLivePreview(); });
});
document.getElementById('nutProfGoal').querySelectorAll('button').forEach(b => {
  b.addEventListener('click', () => { _nutProfGoalVal = b.dataset.v; nutSegActive('nutProfGoal', _nutProfGoalVal); nutProfLivePreview(); });
});

document.getElementById('nutProfileBtn').addEventListener('click', () => nutOpenProfileModal(false));
document.getElementById('nutProfCancel').addEventListener('click', () => {
  document.getElementById('nutProfileModalBg').classList.remove('show');
});
document.getElementById('nutProfSave').addEventListener('click', async () => {
  if (_nutProfileState !== 'ready') { nutToast('Profil pas encore chargé — enregistrement bloqué.'); return; }
  const w = parseFloat(String(document.getElementById('nutProfWeight').value).replace(',', '.'));
  const h = parseFloat(document.getElementById('nutProfHeight').value);
  const a = parseInt(document.getElementById('nutProfAge').value, 10);
  const errEl = document.getElementById('nutProfErr');
  errEl.textContent = '';
  if (!w || !h || !a) { errEl.textContent = 'Poids, taille et âge sont requis.'; return; }
  if (w < 30 || w > 300) { errEl.textContent = 'Poids invalide (30–300 kg).'; return; }
  if (h < 100 || h > 250) { errEl.textContent = 'Taille invalide (100–250 cm).'; return; }
  if (a < 13 || a > 100) { errEl.textContent = 'Âge invalide (13–100 ans).'; return; }
  const btn = document.getElementById('nutProfSave');
  btn.disabled = true; btn.textContent = 'Enregistrement…';
  try {
    const today = nutTodayStr();
    const weightChanged = !_nutProfile || _nutProfile.weight_kg == null || Math.abs(Number(_nutProfile.weight_kg) - w) >= 0.05;
    const fields = {
      weight_kg: w, height_cm: h, age: a,
      sex: _nutProfSexVal,
      activity_level: document.getElementById('nutProfActivity').value,
      goal: _nutProfGoalVal,
      carbs_target_g:   parseFloat(document.getElementById('nutProfCarbs').value)   || null,
      fat_target_g:     parseFloat(document.getElementById('nutProfFat').value)     || null,
    };
    if (weightChanged) fields.weight_updated_at = today;
    await NutData.upsertProfile(fields);
    if (weightChanged) await NutData.logWeighIn(today, w);   // nouvelle pesée → historique
    _nutWeighIns = await NutData.loadWeighIns(180);
    _nutProfile = await NutData.loadProfile();
    if (_nutProfile && NutData.isProfileComplete(_nutProfile)) {
      _nutProfile = await NutData.runWeeklyAdaptiveCheck(_nutProfile, _nutWeighIns);
    }
    document.getElementById('nutProfileModalBg').classList.remove('show');
    nutRecomputeTargets(); nutRenderWeight(); nutLoadWeekly();
    window.haptic && window.haptic('success');
    nutToast('Profil enregistré · cible : ' + nutInt(_nutTargets.calories) + ' kcal' + (weightChanged ? ' · pesée ajoutée à l’historique' : ''));
  } catch (e) {
    console.error(e); document.getElementById('nutProfErr').textContent = 'Enregistrement impossible : ' + (e.message || e) + ' — réessaie.';
  } finally {
    btn.textContent = 'Enregistrer';
    btn.disabled = _nutProfileState !== 'ready';
  }
});

// ── Custom food modal (0 kcal accepté) ──
document.getElementById('nutCfCancel').addEventListener('click', () => {
  document.getElementById('nutCustomFoodModalBg').classList.remove('show');
});
document.getElementById('nutCfSave').addEventListener('click', async () => {
  const errEl = document.getElementById('nutCfErr');
  errEl.textContent = '';
  const name = document.getElementById('nutCfName').value.trim();
  const rawKcal = document.getElementById('nutCfKcal').value.trim();
  const kcal = rawKcal === '' ? 0 : parseFloat(rawKcal.replace(',', '.'));
  if (!name) { errEl.textContent = 'Le nom est requis.'; document.getElementById('nutCfName').focus(); return; }
  if (!Number.isFinite(kcal) || kcal < 0) { errEl.textContent = 'Calories invalides : 0 ou plus (0 kcal accepté, ex. Coca Zéro).'; return; }
  const n = id => { const v = parseFloat(String(document.getElementById(id).value).replace(',', '.')); return Number.isFinite(v) && v >= 0 ? v : 0; };
  const btn = document.getElementById('nutCfSave');
  btn.disabled = true;
  let food;
  try {
    food = await NutData.addCustomFood({
      name,
      calories_per_100g: kcal,
      protein_g: n('nutCfProtein'),
      carbs_g:   n('nutCfCarbs'),
      fat_g:     n('nutCfFat'),
      default_portion_g: n('nutCfPortion') || 100,
    });
  } catch (e) {
    console.error(e); errEl.textContent = 'Création impossible : ' + (e.message || e); btn.disabled = false; return;
  }
  btn.disabled = false;
  const meal = document.getElementById('nutCustomFoodModalBg').dataset.meal || _nutPickerMeal || 'snacks';
  document.getElementById('nutCustomFoodModalBg').classList.remove('show');
  ['nutCfName','nutCfKcal','nutCfProtein','nutCfCarbs','nutCfFat'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('nutCfPortion').value = '100';
  nutToast('Aliment « ' + food.name + ' » créé (' + kcal + ' kcal / 100 g)');
  const picker = document.getElementById('nutPicker_' + meal);
  if (picker) { picker.classList.add('show'); nutSelectFood(food, meal); _nutPickerMeal = meal; }
});

document.getElementById('nutProfileModalBg').addEventListener('click', e => {
  if (e.target === document.getElementById('nutProfileModalBg')) {
    if (document.getElementById('nutProfCancel').style.display !== 'none') {
      document.getElementById('nutProfileModalBg').classList.remove('show');
    }
  }
});
document.getElementById('nutCustomFoodModalBg').addEventListener('click', e => {
  if (e.target === document.getElementById('nutCustomFoodModalBg'))
    document.getElementById('nutCustomFoodModalBg').classList.remove('show');
});

// ════════════════════════════════════════════════════════════
// SEMAINE — récap hebdo
// ════════════════════════════════════════════════════════════
let _wkMonday = TZ.mondayOf(TZ.todayStr());
let _wkReqId = 0;

document.getElementById('wkPrev').addEventListener('click', () => { _wkMonday = TZ.addDays(_wkMonday, -7); wkLoad(); });
document.getElementById('wkNext').addEventListener('click', () => {
  if (_wkMonday >= TZ.mondayOf(TZ.todayStr())) return;
  _wkMonday = TZ.addDays(_wkMonday, 7); wkLoad();
});

async function initWeekTab() { await wkLoad(); }

async function wkLoad() {
  const req = ++_wkReqId;
  const sun = TZ.addDays(_wkMonday, 6);
  const cur = _wkMonday === TZ.mondayOf(TZ.todayStr());
  document.getElementById('wkLabel').textContent = (cur ? 'Cette semaine · ' : '') +
    TZ.fmtFr(_wkMonday, { day:'numeric', month:'short' }) + ' → ' + TZ.fmtFr(sun, { day:'numeric', month:'short' });
  document.getElementById('wkNext').disabled = cur;
  const body = document.getElementById('wkBody');
  body.innerHTML = '<div class="nut-state"><span class="nut-spinner"></span><span>Chargement de la semaine…</span></div>';
  let r, profile = null;
  try {
    [r, profile] = await Promise.all([NutData.loadWeekRecap(_wkMonday), NutData.loadProfile()
      .then(async p => NutData.isProfileComplete(p) ? NutData.runWeeklyAdaptiveCheck(p, await NutData.loadWeighIns()) : p)
      .catch(() => null)]);
  } catch (e) {
    if (req !== _wkReqId) return;
    body.innerHTML = `<div class="nut-state error"><span>Impossible de charger la semaine.</span><button id="wkRetry">Réessayer</button></div>`;
    body.querySelector('#wkRetry').addEventListener('click', wkLoad);
    return;
  }
  if (req !== _wkReqId) return;
  body.innerHTML = wkHtml(r, profile);
}

function wkHtml(r, profile) {
  const kpi = (label, val, sub='', cls='') => `<div class="wk-kpi"><div class="wk-kpi-label">${label}</div><div class="wk-kpi-val ${cls}">${val}</div>${sub ? `<div class="wk-kpi-sub">${sub}</div>` : ''}</div>`;
  const dShort = d => TZ.fmtFr(d, { weekday:'short', day:'numeric' });
  const start = r.startW, end = r.endW;
  const delta = start && end && start.date !== end.date ? end.kg - start.kg : null;
  const target = profile ? NutData.computeDailyTargets(profile).calories : null;
  const pAvg = r.avgProtein;

  let h = `<div class="wk-card"><div class="sf-eyebrow" style="margin-bottom:10px">Bilan</div><div class="wk-kpis">`;
  h += kpi('Poids début', start ? nutKg(start.kg) + ' kg' : '—', start ? dShort(start.date) + (start.date < r.monday ? ' (sem. préc.)' : '') : 'aucune pesée');
  h += kpi('Poids fin', end ? nutKg(end.kg) + ' kg' : '—', end ? dShort(end.date) : 'aucune pesée');
  h += kpi('Variation', delta == null ? '—' : (delta > 0 ? '+' : delta < 0 ? '−' : '±') + nutKg(Math.abs(delta)) + ' kg', r.inWeek.length + ' pesée' + (r.inWeek.length > 1 ? 's' : ''), delta == null ? '' : delta < 0 ? 'good' : delta > 0 ? 'bad' : '');
  h += kpi('Calories moy.', r.avgKcal != null ? nutInt(r.avgKcal) : '—', target ? 'cible ' + nutInt(target) : (r.loggedDays + ' j loggés'));
  h += kpi('Protéines moy.', pAvg != null ? pAvg + ' g' : '—', 'objectif 200 g', pAvg == null ? '' : pAvg >= 190 ? 'good' : pAvg >= 150 ? 'warn' : 'bad');
  h += kpi('Jours loggés', r.loggedDays + ' / 7', 'repas saisis');
  h += `</div></div>`;

  // Projection 90 kg
  const pr = r.projection;
  let proj = '';
  if (pr.status === 'ok') {
    const weeks = Math.round(pr.days / 7);
    proj = `<strong>${TZ.fmtFr(pr.date, { day:'numeric', month:'long', year:'numeric' })}</strong>Au rythme actuel (${pr.perWeek < 0 ? '−' : '+'}${nutKg(Math.abs(pr.perWeek), 2)} kg/sem sur 28 j), tu atteindras 90 kg dans environ ${weeks} semaine${weeks > 1 ? 's' : ''} (${nutKg(pr.current)} kg aujourd’hui).`;
  } else if (pr.status === 'reached') {
    proj = `<strong>Objectif atteint 🎉</strong>Tu es à ${nutKg(pr.current)} kg, sous la barre des 90 kg.`;
  } else if (pr.status === 'not_losing') {
    proj = `<strong>Pas de date estimable</strong>Tendance sur 28 j : ${pr.perWeek >= 0 ? '+' : '−'}${nutKg(Math.abs(pr.perWeek), 2)} kg/sem — il faut une tendance à la baisse pour projeter 90 kg.`;
  } else if (pr.status === 'not_enough') {
    proj = `<strong>Pas encore assez de données</strong>Pèse-toi sur au moins une semaine pour estimer la date d’atteinte de 90 kg.`;
  } else {
    proj = `<strong>Aucune pesée</strong>Enregistre ton poids dans l’onglet Nutrition.`;
  }
  h += `<div class="wk-card"><div class="sf-eyebrow" style="margin-bottom:8px">Projection 90 kg</div><div class="wk-proj">${proj}</div></div>`;

  // Ajustement adaptatif du dimanche de cette semaine
  const step = profile && Array.isArray(profile.adaptive_history) ? profile.adaptive_history.find(s => s.week_end === r.sunday) : null;
  if (step) {
    h += `<div class="wk-card"><div class="sf-eyebrow" style="margin-bottom:8px">Cible adaptative · dimanche</div><div class="wk-proj" style="font-size:13px">${nutEsc(NutData.explainAdaptiveStep(step))}</div><div class="wk-note">Ajustement cumulé après ce calcul : ${step.adjust_after >= 0 ? '+' : '−'}${Math.abs(step.adjust_after)} kcal.</div></div>`;
  }

  // Habitudes cochées par jour
  const days = r.habitDays;
  const L = ['L','M','M','J','V','S','D'];
  h += `<div class="wk-card"><div class="sf-eyebrow" style="margin-bottom:8px">Habitudes cochées</div>`;
  if (!r.habits.length) {
    h += `<div class="wk-note">Aucune habitude active.</div>`;
  } else {
    h += `<table class="wk-habits"><thead><tr><th></th>${days.map((d, i) => `<th title="${TZ.fmtFr(d.date, { weekday:'long', day:'numeric' })}">${L[i]}<br>${Number(d.date.slice(8))}</th>`).join('')}</tr></thead><tbody>`;
    r.habits.forEach(hb => {
      h += `<tr><td title="${nutEsc(hb.name)}">${nutEsc(hb.icon || '●')} ${nutEsc(hb.name)}</td>`;
      days.forEach(d => {
        const on = d.done.includes(hb.id);
        const log = on ? r.habitLogs.find(l => l.habit_id === hb.id && l.date === d.date) : null;
        h += `<td><span class="wk-dot${on ? ' on' : ''}" ${log && log.notes ? `title="${nutEsc(log.notes)}"` : ''}>${on ? '✓' : '·'}</span></td>`;
      });
      h += `</tr>`;
    });
    h += `<tr class="wk-total"><td>Total</td>${days.map(d => `<td>${d.done.length}/${r.habits.length}</td>`).join('')}</tr></tbody></table>`;
    const cardio = r.habitLogs.filter(l => l.notes && r.habits.some(hb => hb.id === l.habit_id && /cardio|run/i.test(hb.name)));
    if (cardio.length) h += `<div class="wk-note">Cardio : ${cardio.map(l => TZ.fmtFr(l.date, { weekday:'short' }) + ' — ' + nutEsc(l.notes)).join(' · ')}</div>`;
  }
  h += `</div>`;
  return h;
}

// Onglet initial : à la toute fin du module, pour que toutes les variables
// (let/const) des onglets soient déjà initialisées.
const _savedTab = localStorage.getItem('intake:active_tab') || 'stack';
switchTab(_savedTab);

// ── Sommeil, pas, cœur : même fenêtre que dans Bilan ────────────
document.querySelectorAll('[data-saisie]').forEach(b => b.addEventListener('click', async () => {
  const { ouvrirSaisie } = await import('../saisie-ui.js');
  ouvrirSaisie({ type: b.dataset.saisie, date: TZ.todayStr(), onDone: () => window.allinToast && window.allinToast('Enregistré. À voir dans Bilan › Mois.') });
}));
