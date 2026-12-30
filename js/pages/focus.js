// focus.html — script de la page (extrait du HTML)
import { requireAuth } from '../auth.js';
import { initUserMenu } from '../user-menu.js';
import { todayStr, addDays, mondayOf, diffDays, dateStr, fmtFr, APP_TZ } from '../tz.js';
import * as Focus from '../focus-data.js';

const user = await requireAuth();
initUserMenu(user);

const $ = id => document.getElementById(id);
const DEVICE = { mac: 'Mac', iphone: 'iPhone' };
const LOG_STEP = 30;
const DAILY_TIMERS = 4, TIMER_MINUTES = 50; // la série habituelle dans Focus50
let all = [];
let days = Number(localStorage.getItem('focus_range') ?? 7);
let picked = null;
let logCount = LOG_STEP;

// ── Petits outils ────────────────────────────────────────────
function el(tag, className, ...children) { // le texte passe par append : jamais de HTML
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter(c => c != null));
  return node;
}
function duration(seconds) {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
const time = iso => new Date(iso).toLocaleTimeString('fr-FR', { timeZone: APP_TZ, hour: '2-digit', minute: '2-digit' });
const dayOf = row => dateStr(new Date(row.started_at));
function dayName(day) {
  const ago = diffDays(day, todayStr());
  return ago === 0 ? "Aujourd'hui" : ago === 1 ? 'Hier' : fmtFr(day, { weekday: 'long', day: 'numeric', month: 'long' });
}
function message(title, text, canRetry = false) {
  $('message').hidden = !title;
  $('messageTitle').textContent = title || '';
  $('messageText').textContent = text || '';
  $('messageActions').hidden = !canRetry;
}

// ── Import depuis le Mac ou l'iPhone ─────────────────────────
let pending = null;
function readImport() {
  if (!location.hash.startsWith('#import=')) return;
  $('importCard').hidden = false;
  try {
    pending = Focus.parseImport(location.hash);
    if (!pending) throw new Error('Lien incomplet');
    const { source, sessions } = pending;
    $('importTitle').textContent = `Ajouter les sessions de ton ${DEVICE[source]} ?`;
    $('importText').textContent = sessions.length
      ? `${plural(sessions.length, 'session')}, ${duration(Focus.sumSeconds(sessions))}. Celles déjà envoyées sont mises à jour, sans doublon.`
      : 'Le log envoyé est vide.';
    $('importYes').hidden = !sessions.length;
  } catch {
    pending = null;
    $('importTitle').textContent = 'Envoi illisible';
    $('importText').textContent = 'Le lien est abîmé ou incomplet. Relance l\'envoi depuis Focus50.';
    $('importYes').hidden = true;
  }
}
function closeImport() {
  pending = null;
  $('importCard').hidden = true;
  history.replaceState(null, '', location.pathname);
}
$('importNo').onclick = closeImport;
$('importYes').onclick = async () => {
  if (!pending) return;
  $('importYes').disabled = true;
  try {
    await Focus.importSessions(user.id, pending.source, pending.sessions);
    window.allinToast?.(`${plural(pending.sessions.length, 'session ajoutée', 'sessions ajoutées')}`);
    closeImport();
    await load();
  } catch (error) {
    if (Focus.isMissingTable(error)) showMissingTable();
    else window.allinToast?.("L'ajout a échoué. Vérifie ta connexion et réessaie.", 'error');
  } finally {
    $('importYes').disabled = false;
  }
};
window.addEventListener('hashchange', readImport);

// ── Chargement ───────────────────────────────────────────────
function showMissingTable() {
  message('Il reste une étape', 'Exécute supabase/migrations/20261230_focus_sessions.sql dans Supabase → SQL Editor, puis réessaie.', true);
}
async function load() {
  try {
    all = await Focus.loadSessions(user.id);
    render();
  } catch (error) {
    $('content').hidden = true;
    if (Focus.isMissingTable(error)) showMissingTable();
    else message('Impossible de charger tes sessions', 'Vérifie ta connexion.', true);
  }
}
$('retry').onclick = () => { message('Chargement…'); load(); };

// ── Affichage ────────────────────────────────────────────────
$('ranges').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  days = Number(button.dataset.days);
  localStorage.setItem('focus_range', days);
  picked = null;
  logCount = LOG_STEP;
  render();
};
$('more').onclick = () => { logCount += LOG_STEP; renderLog(inRange()); };

function inRange(back = 0) { // back = 1 : la période d'avant
  if (!days) return back ? [] : all;
  const last = addDays(todayStr(), -days * back), first = addDays(last, 1 - days);
  return all.filter(r => { const d = dayOf(r); return d >= first && d <= last; });
}

function render() {
  const isEmpty = !all.length;
  $('content').hidden = isEmpty;
  if (isEmpty) {
    message('Aucune session pour l\'instant', 'Dans Focus50, ouvre le log puis appuie sur «\u00a0Envoyer vers All In\u00a0» sur ton Mac, ou sur «\u00a0All In\u00a0» dans le grand widget iPhone.');
    return;
  }
  message(null);
  for (const b of $('ranges').children) {
    const isOn = Number(b.dataset.days) === days;
    b.classList.toggle('active', isOn);
    b.setAttribute('aria-pressed', isOn);
  }
  renderToday();
  const rows = inRange();
  renderSummary(rows);
  renderChart(rows);
  renderTypes(rows);
  renderLog(rows);
}

function renderToday() {
  const goal = DAILY_TIMERS * TIMER_MINUTES * 60;
  const done = Focus.secondsByDay(all)[todayStr()] || 0;
  $('today').textContent = duration(done);
  $('ring').style.strokeDashoffset = 100 - Math.min(100, done / goal * 100);
  $('ring').style.visibility = done ? '' : 'hidden'; // sinon le bout rond laisse un point
  $('todayNote').textContent = done >= goal
    ? 'Ta série du jour est faite.'
    : `Encore ${duration(goal - done)} pour ta série de ${DAILY_TIMERS} × ${TIMER_MINUTES} min`;
}

function renderSummary(rows) {
  const total = Focus.sumSeconds(rows);
  const worked = Object.keys(Focus.secondsByDay(rows)).length;
  $('total').textContent = duration(total);
  const before = Focus.sumSeconds(inRange(1));
  const change = total - before;
  $('trend').textContent = !days ? 'depuis le début'
    : !before ? `sur ${days} jours`
    : Math.abs(change) < 60 ? `comme les ${days} jours d'avant`
    : `${duration(Math.abs(change))} de ${change > 0 ? 'plus' : 'moins'} que les ${days} jours d'avant`;
  const by = source => duration(Focus.sumSeconds(rows.filter(r => r.source === source)));
  const stats = [['Par jour actif', worked ? duration(total / worked) : '–'], ['Mac', by('mac')], ['iPhone', by('iphone')]];
  $('stats').replaceChildren(...stats.map(([label, value]) => el('div', '', el('dt', 'fc-label', label), el('dd', 'mono', value))));
}

/** Une colonne par jour, ou par semaine sur « Tout ». */
function buckets(rows) {
  const byDay = Focus.secondsByDay(rows), today = todayStr();
  if (days) {
    return Array.from({ length: days }, (_, i) => {
      const day = addDays(today, i + 1 - days);
      return { day, seconds: byDay[day] || 0, name: dayName(day) };
    });
  }
  const weeks = {};
  for (const [day, seconds] of Object.entries(byDay)) weeks[mondayOf(day)] = (weeks[mondayOf(day)] || 0) + seconds;
  const oldest = Object.keys(weeks).sort()[0], floor = addDays(mondayOf(today), -49);
  const out = [];
  for (let day = oldest < floor ? oldest : floor; day <= today; day = addDays(day, 7)) {
    out.push({ day, seconds: weeks[day] || 0, name: 'Semaine du ' + fmtFr(day, { day: 'numeric', month: 'long' }) });
  }
  return out.slice(-52);
}

function renderChart(rows) {
  const data = buckets(rows), peak = Math.max(1, ...data.map(b => b.seconds));
  $('chartTitle').textContent = days ? 'Par jour' : 'Par semaine';
  const select = bucket => {
    picked = bucket.day;
    [...$('chart').children].forEach((c, i) => c.classList.toggle('on', data[i].day === picked));
    $('pick').replaceChildren(el('span', 'fc-note', bucket.name), el('b', 'mono', duration(bucket.seconds)));
  };
  $('chart').replaceChildren(...data.map(bucket => {
    const bar = el('i');
    bar.style.height = bucket.seconds ? Math.max(2, bucket.seconds / peak * 100) + '%' : '0';
    const column = el('button', 'fc-col', bar);
    column.setAttribute('aria-label', `${bucket.name} : ${duration(bucket.seconds)}`);
    column.onclick = column.onmouseenter = column.onfocus = () => select(bucket);
    return column;
  }));
  const step = Math.ceil(data.length / 7);
  $('axis').replaceChildren(...data.map((b, i) => el('span', '',
    (data.length - 1 - i) % step ? '' : fmtFr(b.day, days === 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }))));
  $('axis').classList.toggle('dense', step > 1);
  select(data.find(b => b.day === picked) || data[data.length - 1]);
}

function renderTypes(rows) {
  const { averages, untyped } = Focus.averagesByType(rows, all);
  const longest = Math.max(1, ...averages.map(a => a.average));
  $('types').replaceChildren(...averages.map(a => {
    const bar = el('i');
    bar.style.width = a.average / longest * 100 + '%';
    const count = !a.done ? `${a.open} en cours, aucune terminée`
      : plural(a.done, 'terminée') + (a.open ? `, ${a.open} en cours` : '');
    return el('li', 'fc-type',
      el('div', 'fc-line', el('strong', '', a.name), el('strong', 'mono', duration(a.average))),
      el('div', 'fc-bar', bar),
      el('div', 'fc-line fc-note', el('span', '', count),
        a.counted > 1 ? el('span', '', `de ${duration(a.min)} à ${duration(a.max)}`) : null));
  }));
  $('typesNote').textContent = !averages.length
    ? 'Donne un type à tes tâches dans Focus50 pour voir combien de temps elles te prennent.'
    : untyped ? `${plural(untyped, 'tâche')} sans type, à classer dans Focus50.` : '';
}

function renderLog(rows) {
  const box = $('log'), shown = rows.slice(0, logCount);
  box.replaceChildren();
  $('more').hidden = rows.length <= logCount;
  if (!rows.length) { box.append(el('p', 'fc-note', 'Rien sur cette période.')); return; }
  const totals = Focus.secondsByDay(rows);
  let list, current;
  for (const row of shown) {
    const day = dayOf(row);
    if (day !== current) {
      current = day;
      list = el('ul', 'fc-list');
      box.append(el('div', 'fc-day fc-label', el('span', '', dayName(day)), el('span', 'mono', duration(totals[day]))), list);
    }
    const title = row.task_title, remove = el('button', 'fc-del', '×');
    remove.setAttribute('aria-label', `Supprimer ${title}`);
    remove.onclick = async () => {
      if (!confirm(`Supprimer « ${title} », ${duration(row.seconds)} ?`)) return;
      try {
        await Focus.deleteSession(row.id);
        all = all.filter(r => r.id !== row.id);
        render();
      } catch { window.allinToast?.('Suppression impossible. Réessaie.', 'error'); }
    };
    const type = row.task_type && row.task_type !== title ? row.task_type : null;
    list.append(el('li', 'fc-session',
      el('div', '', el('strong', '', title),
        el('div', 'fc-meta',
          el('span', 'mono', `${time(row.started_at)} – ${time(row.ended_at)}`),
          type ? el('span', 'fc-badge gold', type) : null,
          el('span', 'fc-badge', DEVICE[row.source]))),
      el('b', 'mono', duration(row.seconds)), remove));
  }
}

readImport();
await load();
