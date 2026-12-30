// ── Relevé bancaire PDF → opérations classées ──────────────────
// Tout se passe sur l'appareil : le PDF n'est ni envoyé ni conservé.
// 1. lirePdf      : texte du PDF, remis en lignes grâce aux positions
// 2. extraire     : dates, libellés, montants, sens (débit ou crédit), contrôle du solde
// 3. classer      : catégorie d'après le marchand, plus tes corrections passées
// 4. abonnements  : marques connues ou paiements qui reviennent chaque mois

const sansAccent = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const norm = s => sansAccent(String(s || '')).toLowerCase().replace(/\s+/g, ' ').trim();

// ── 1. Lecture ─────────────────────────────────────────────────
let _lib = null;
async function lib() {
  if (_lib) return _lib;
  _lib = await import('./vendor/pdfjs/pdf.min.mjs');
  _lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  return _lib;
}

/** demanderMotDePasse(incorrect) → Promise<string|null> pour les relevés protégés. */
export async function lirePdf(file, demanderMotDePasse) {
  const pdfjs = await lib();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  task.onPassword = async (set, why) => {
    const mdp = demanderMotDePasse ? await demanderMotDePasse(why === pdfjs.PasswordResponses.INCORRECT_PASSWORD) : null;
    if (mdp) set(mdp); else task.destroy();
  };
  let doc;
  try { doc = await task.promise; }
  catch (e) { throw Object.assign(new Error(/password|destroy/i.test(e.message + e.name) ? 'mot_de_passe' : 'illisible'), { cause: e }); }
  const lignes = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    const mots = items.filter(i => i.str.trim()).map(i => ({ t: i.str, x: i.transform[4], x2: i.transform[4] + i.width, y: i.transform[5] })).sort((a, b) => b.y - a.y || a.x - b.x);
    let cur = null;
    for (const m of mots) {
      if (cur && Math.abs(cur.y - m.y) <= 3) cur.mots.push(m);
      else lignes.push(cur = { page: n, y: m.y, mots: [m] });
    }
  }
  await task.destroy();
  lignes.forEach(l => {
    l.mots.sort((a, b) => a.x - b.x);
    l.txt = l.mots.reduce((s, m, i) => s + (i && m.x - l.mots[i - 1].x2 > 1 ? ' ' : '') + m.t, '').replace(/\s+/g, ' ').trim();
  });
  if (lignes.reduce((n, l) => n + l.txt.length, 0) < 40) throw new Error('image');
  return lignes;
}

// ── 2. Extraction ──────────────────────────────────────────────
const MOIS = { jan: 1, janv: 1, january: 1, janvier: 1, feb: 2, fev: 2, fevr: 2, february: 2, fevrier: 2, mar: 3, mars: 3, march: 3, apr: 4, avr: 4, april: 4, avril: 4, may: 5, mai: 5, jun: 6, juin: 6, june: 6, jul: 7, juil: 7, july: 7, juillet: 7, aug: 8, aou: 8, aout: 8, august: 8, sep: 9, sept: 9, september: 9, septembre: 9, oct: 10, october: 10, octobre: 10, nov: 11, november: 11, novembre: 11, dec: 12, december: 12, decembre: 12 };
const M = Object.keys(MOIS).sort((a, b) => b.length - a.length).join('|');
const D_ISO = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/, D_NUM = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?(?![\d.,])/;
const D_JM = new RegExp(`^(\\d{1,2})(?:er)?[ -]?(${M})\\.?(?:[ ,-]+(\\d{4}))?(?![a-z])`), D_MJ = new RegExp(`^(${M})\\.? ?(\\d{1,2})(?:,? (\\d{4}))?(?!\\d)`);

/** Date en tête de texte → { j, m, a, reste } ou null. mj = true si le relevé écrit mois/jour. */
function dateEnTete(txt, mj) {
  const s = sansAccent(txt).toLowerCase(); let r;
  const ok = (j, m, a, len) => m >= 1 && m <= 12 && j >= 1 && j <= 31 ? { j, m, a: a ? (a < 100 ? 2000 + a : a) : null, reste: txt.slice(len).trim() } : null;
  if ((r = D_ISO.exec(s))) return ok(+r[3], +r[2], +r[1], r[0].length);
  if ((r = D_JM.exec(s))) return ok(+r[1], MOIS[r[2]], +r[3] || null, r[0].length);
  if ((r = D_MJ.exec(s))) return ok(+r[2], MOIS[r[1]], +r[3] || null, r[0].length);
  if ((r = D_NUM.exec(s))) return mj ? ok(+r[2], +r[1], +r[3] || null, r[0].length) : ok(+r[1], +r[2], +r[3] || null, r[0].length);
  return null;
}

const MONTANT = /(?:[-−+(]\s?)?(?:[$€£]\s?)?(?:\d{1,3}(?:[ \u00a0\u202f'’,.]\d{3})+|\d+)[.,]\d{2}(?!\d)(?:\s?[$€£])?(?:\s?(?:CR|DR|DT|CT)\b)?\s?[-−)]?/g;
const SEUL = new RegExp('^' + MONTANT.source + '$');
function lireMontant(s) {
  const neg = /[-−(]/.test(s) || /\bD[RT]\b/.test(s), cr = /\bC[RT]\b/.test(s);
  const d = s.replace(/[^\d.,]/g, ''), v = Number(d.slice(0, -3).replace(/[.,]/g, '') + '.' + d.slice(-2));
  return { v, neg, cr };
}

const EXCLURE = /solde (d['’ ]?ouverture|de fermeture|precedent|anterieur|initial|final|reporte|au|crediteur|debiteur|courant|nouveau)|nouveau solde|ancien solde|opening balance|closing balance|previous balance|new balance|balance forward|statement balance|starting balance|ending balance|\btotal\b|sous-total|subtotal|paiement minimum|minimum payment|limite de credit|credit limit|credit disponible|available credit|\bpage \d/;
const OUV = /solde (d['’ ]?ouverture|precedent|anterieur|initial|reporte)|ancien solde|opening balance|previous balance|balance forward|starting balance/, FER = /solde (de fermeture|final|nouveau)|nouveau solde|closing balance|new balance|ending balance/;
const COLS = { debit: /^(debits?|retraits?|withdrawals?|paiements? emis|cheques? et debits?|sorties?|money out)/, credit: /^(credits?|depots?|deposits?|entrees?|money in)/, solde: /^(soldes?|balance)/, montant: /^(montants?|amounts?)/ };

export function extraire(lignes) {
  const plein = norm(lignes.map(l => l.txt).join('\n'));
  const annees = [...plein.matchAll(/\b(20[1-4]\d)\b/g)].map(m => +m[1]);
  const anneeMax = annees.length ? Math.max(...annees.filter(a => a <= new Date().getFullYear() + 1)) : new Date().getFullYear();
  // Mois/jour ou jour/mois : un nombre > 12 en 2e position tranche
  const nums = lignes.map(l => D_NUM.exec(l.txt)).filter(Boolean);
  const mj = nums.some(r => +r[2] > 12) || (!nums.some(r => +r[1] > 12) && /\bmm\/dd|transaction date/.test(plein));
  const carte = /(carte de credit|credit card|mastercard|\bvisa\b|american express|limite de credit|credit limit)/.test(plein) && !/(releve de compte (cheque|bancaire)|chequing|checking|compte courant)/.test(plein);
  const devise = /\busd\b/.test(plein) && !/\bcad\b|canad|quebec|desjardins/.test(plein) ? 'USD' : /\bcad\b|\$/.test(plein) ? 'CAD' : /€|\beur\b/.test(plein) ? 'EUR' : /\bchf\b/.test(plein) ? 'CHF' : /\bdzd\b|dinar/.test(plein) ? 'DZD' : /£|\bgbp\b/.test(plein) ? 'GBP' : null;

  let cols = null, date = null, prec = null, ouv = null, fer = null; const ops = [], ignorees = [];
  for (const l of lignes) {
    const n = norm(l.txt);
    // En-tête de colonnes : on retient où sont débit, crédit, solde
    const h = {}; l.mots.forEach(m => { const t = norm(m.t); for (const k in COLS) if (COLS[k].test(t) && m.t.length < 40) h[k] ??= m.x2; });
    if ((h.debit && h.credit) || (h.montant && /date|description|libelle|details/.test(n)) || (h.solde && (h.debit || h.credit))) { cols = h; prec = null; continue; }

    // Un montant est d'abord un mot du PDF à lui seul ; sinon on le cherche dans la ligne
    // (« STORE 5 » suivi de « 123.45 » ne doit pas devenir 5 123,45)
    const montants = [];
    l.mots.forEach((m, k) => {
      const t = m.t.trim(); if (!SEUL.test(t)) return;
      const av = l.mots[k - 1], signe = av && /^[-−+$€£(]{1,2}$/.test(av.t.trim()) ? av.t.trim() : '', ap = l.mots[k + 1], suf = ap && /^(CR|DR|DT|CT|-|−|\))$/.test(ap.t.trim()) ? ' ' + ap.t.trim() : '';
      montants.push({ ...lireMontant(signe + t + suf), x2: m.x2, x: (signe ? av : m).x });
    });
    if (!montants.length) for (const m of l.txt.matchAll(MONTANT)) montants.push({ ...lireMontant(m[0]), i: m.index });
    const dernier = montants.at(-1);
    if (OUV.test(n) && dernier) { ouv ??= dernier.v * (dernier.neg ? -1 : 1); prec = null; if (dateEnTete(l.txt, mj)) date = dateEnTete(l.txt, mj); continue; }
    if (FER.test(n) && dernier) { fer = dernier.v * (dernier.neg ? -1 : 1); prec = null; continue; }
    if (EXCLURE.test(n)) { prec = null; continue; }

    let d = dateEnTete(l.txt, mj), lib = d ? d.reste : l.txt;
    if (d) { date = d; const d2 = dateEnTete(lib, mj); if (d2 && d2.reste) lib = d2.reste; }
    if (!montants.length || !(d || date)) { // suite d'un libellé sur la ligne du dessous
      if (d && lib) prec = { attente: lib, d };
      else if (prec && !prec.attente && !montants.length && l.page === prec.page && prec.y - l.y < 16 && lib.length < 60 && prec.lib.length < 60) { prec.lib += ' ' + lib; prec.y = l.y; }
      continue;
    }
    if (!d && !(prec && (prec.attente || l.page === prec.page))) continue;
    // Position horizontale de chaque montant, pour le rattacher à sa colonne
    let deb = null, cre = null, sol = null, brut = null;
    if (cols && montants[0].x2 != null) montants.forEach(a => {
      const k = Object.keys(cols).sort((p, q) => Math.abs(cols[p] - a.x2) - Math.abs(cols[q] - a.x2))[0];
      if (k === 'debit') deb = a; else if (k === 'credit') cre = a; else if (k === 'solde') sol = a; else brut = a;
    });
    if (!deb && !cre && !brut) { brut = montants.length > 1 ? montants.at(-2) : montants[0]; sol = montants.length > 1 ? montants.at(-1) : sol; }
    let texte = montants[0].x != null
      ? l.mots.filter(m => m.x2 <= montants[0].x + 1).reduce((t, m, k, a) => t + (k && m.x - a[k - 1].x2 > 1 ? ' ' : '') + m.t, '')
      : l.txt.slice(0, montants[0].i);
    for (let k = 0; k < 2 && d; k++) { const r = dateEnTete(texte.trim(), mj); if (r) texte = r.reste; }
    texte = texte.trim(); if (prec?.attente && !d) { texte = (prec.attente + ' ' + texte).trim(); d = prec.d; }
    if (!texte || texte.length < 2) { ignorees.push(l.txt); continue; }
    const a = deb || cre || brut; if (!a.v) continue;
    ops.push(prec = { d: d || date, lib: texte, v: a.v, sens: deb ? (deb.neg ? 'credit' : 'debit') : cre ? (cre.neg ? 'debit' : 'credit') : null, neg: a.neg, cr: a.cr, solde: sol ? sol.v * (sol.neg ? -1 : 1) : null, page: l.page, y: l.y });
  }

  // Année : les mois après la fin du relevé appartiennent à l'année d'avant
  const moisFin = ops.length ? (ops.some(o => o.d.m === 12) && ops.some(o => o.d.m === 1) ? 1 : null) : null;
  // Sens manquant : solde courant d'abord, puis signe, puis libellé
  let s0 = ouv;
  ops.forEach(o => {
    if (!o.sens && o.solde != null && s0 != null) { const diff = o.solde - s0; if (Math.abs(Math.abs(diff) - o.v) < .011) o.sens = diff > 0 !== carte ? 'credit' : 'debit'; }
    if (o.solde != null) s0 = o.solde; else if (s0 != null && o.sens) s0 += (o.sens === 'credit') !== carte ? o.v : -o.v;
    if (!o.sens) {
      const n = norm(o.lib);
      if (o.cr) o.sens = 'credit';
      else if (carte) o.sens = o.neg || /\b(paiement|payment|remboursement|refund|remise)\b/.test(n) ? 'credit' : 'debit';
      else if (o.neg) o.sens = 'debit';
      else if (/\b(paie|paye|payroll|salaire|salary|depot|deposit|virement recu|remboursement|refund|bourse|interets? (recu|crediteur))\b/.test(n)) o.sens = 'credit';
      else { o.sens = 'debit'; o.incertain = true; }
    }
  });
  // Un relevé qui met un « - » devant les dépenses : tout montant sans signe est une entrée
  if (!carte && ops.filter(o => o.neg).length > 2) ops.forEach(o => { if (o.incertain) { o.sens = 'credit'; o.incertain = false; } });

  const vus = {};
  const out = ops.map(o => {
    const a = o.d.a || (moisFin && o.d.m > 6 ? anneeMax - 1 : anneeMax), date = `${a}-${String(o.d.m).padStart(2, '0')}-${String(o.d.j).padStart(2, '0')}`;
    const cle = `${date}|${norm(o.lib)}|${o.v.toFixed(2)}|${o.sens}`; vus[cle] = (vus[cle] || 0) + 1;
    return { date, libelle: o.lib.replace(/\s+/g, ' ').trim(), montant: o.v, sens: o.sens, incertain: !!o.incertain, ref: hash(cle + '|' + vus[cle]) };
  });
  const net = out.reduce((s, o) => s + (o.sens === 'credit' ? 1 : -1) * o.montant, 0), attendu = ouv != null && fer != null ? (carte ? ouv - fer : fer - ouv) : null;
  return { operations: out, devise, carte, controle: attendu == null ? null : { ok: Math.abs(net - attendu) < .02, ecart: Math.round((net - attendu) * 100) / 100 }, ignorees };
}
function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }

// ── 3. Classement ──────────────────────────────────────────────
export const CATEGORIES = { housing: 'Logement', food: 'Alimentation', transport: 'Transport', leisure: 'Loisirs', education: 'Éducation', health: 'Santé', subscriptions: 'Abonnements', other_expense: 'Autres dépenses' };
export const REVENUS = { salary: 'Salaire', scholarship: 'Bourse', freelance: 'Freelance', dividends: 'Dividendes', other_income: 'Autres revenus' };
// [nom affiché, motif] : services payés chaque mois
const MARQUES = [['Netflix', /netflix/], ['Spotify', /spotify/], ['Apple', /apple\.com\/?bill|itunes|apple services|icloud/], ['YouTube Premium', /youtube|google \*?you/], ['Google One', /google (one|storage)|google \*?google/], ['Disney+', /disney ?(plus|\+)/], ['Amazon Prime', /prime (video|membership)|amazon\s*prime|amzn prime/], ['ChatGPT', /openai|chatgpt/], ['Claude', /anthropic|claude\.ai/], ['Microsoft 365', /microsoft ?(\*|365|office)|msft/], ['Adobe', /adobe/], ['Canva', /canva/], ['Notion', /notion/], ['Dropbox', /dropbox/], ['Crave', /\bcrave\b/], ['Tou.tv', /tou\.?tv/], ['Deezer', /deezer/], ['Canal+', /canal ?(\+|plus)/], ['PlayStation Plus', /playstation|sony interactive/], ['Xbox', /xbox/], ['LinkedIn Premium', /linkedin/], ['Hevy', /\bhevy\b/], ['CaseCoach', /casecoach/], ['BIWS', /breaking into wall|\bbiws\b/],
  ['Vidéotron', /videotron/], ['Fizz', /\bfizz\b/], ['Bell', /\bbell (canada|mobil|media)|\bbell\b.*(paiement|bill|pmt)/], ['Telus', /telus/], ['Koodo', /koodo/], ['Rogers', /rogers/], ['Fido', /\bfido\b/], ['Virgin Plus', /virgin (plus|mobile)/], ['Public Mobile', /public mobile/], ['Freedom Mobile', /freedom mobile/], ['Free', /free (mobile|telecom)/], ['Orange', /orange (sa|mobile|france)/], ['SFR', /\bsfr\b/],
  ['Éconofitness', /econo ?fitness/], ['Nautilus Plus', /nautilus/], ['Énergie Cardio', /energie cardio/], ['World Gym', /world gym/], ['Planet Fitness', /planet fitness/], ['Basic-Fit', /basic.?fit/]];
const REGLES = [
  ['ignorer', /paiement (carte|visa|mastercard|mc)|(visa|mastercard|credit card|carte de credit).*(paiement|payment|pmt)|payment.*thank|paiement.*merci|merci.*paiement|virement (entre comptes|interne|a mon|vers mon)|transfer (to|from) (savings|chequing|own)|virement epargne|questrade|wealthsimple|disnat|interactive brokers|courtage|\bceli\b|\breer\b|\btfsa\b|\brrsp\b/],
  ['housing', /loyer|\brent\b|hydro.?quebec|energir|\bedf\b|engie|assurance (habitation|locataire)|hypotheque|mortgage|condo|syndicat|ikea|canadian tire|\brona\b|home depot|leroy merlin/],
  ['food', /metro (plus|\d|inc)|\biga\b|provigo|maxi\b|super ?c\b|loblaw|walmart|costco|adonis|\bpa nature|marche|epicerie|grocer|supermarche|carrefour|auchan|lidl|aldi|monoprix|franprix|intermarche|depanneur|couche.?tard|7.?eleven|restaurant|resto|cafe|coffee|starbucks|tim horton|mcdonald|subway|burger|pizza|sushi|poulet|boulang|patisserie|uber ?\*? ?eats|ubereats|doordash|skip ?the|deliveroo|just eat|a&w|harvey|kfc|pharmaprix food|boucherie|halal|thai|ramen|tacos|bar laitier/],
  ['transport', /\bstm\b|\bopus\b|\bexo\b|\bartm\b|\brtl\b|\bstl\b|uber|lyft|taxi|\beva\b|bixi|communauto|petro|esso|shell|ultramar|essence|station.?service|parking|stationnement|indigo park|via rail|\bsncf\b|\bratp\b|air canada|air transat|air algerie|westjet|flair|airport|aeroport|orleans express|\bsaaq\b|car rental|enterprise rent|hertz/],
  ['education', /\bhec\b|universit|college|cegep|\becole\b|school|tuition|scolar|udemy|coursera|\bets\b.*toefl|toefl|\bedhec\b|librairie|bookstore|renaud.?bray|archambault|indigo (books|livres)|coop hec|omnivox|amazon.*book/],
  ['health', /pharma|jean coutu|familiprix|uniprix|shoppers|brunet|proxim|clinique|clinic|dentist|dentaire|medecin|physio|psycho|optomet|lunett|hopital|hospital|\bgym\b|proteine|supplement|gnc|popeye'?s supp|decathlon|sport.?expert/],
  ['leisure', /cinema|cineplex|guzzo|steam|nintendo|ticketmaster|evenko|billet|concert|spectacle|musee|museum|hotel|airbnb|booking\.com|expedia|\bsaq\b|\bbar\b|\bpub\b|club|zara|h&m|uniqlo|simons|winners|nike|adidas|sephora|fnac|best buy|bureau en gros|amazon|amzn|aliexpress|shein|temu/],
];
const REV = [['salary', /paie\b|payroll|salaire|salary|\bpay\b|traitement/], ['scholarship', /bourse|scholarship|\bafe\b|aide financiere|\bprets? etud/], ['dividends', /dividend|interet|interest/], ['freelance', /stripe|paypal.*(transfer|virement)|upwork|fiverr/]];

/** Clé stable d'un marchand : « NETFLIX.COM 866-579 ON » et « Netflix.com #12 » donnent la même. */
export function marchand(lib) {
  const n = norm(lib).replace(/^(achat|purchase|pos|paiement|payment|debit|prelevement|preauthorized|pre-?autorise|retrait direct|interac|sq \*|tst\*|paypal \*|sp |cb )+\s*/g, '');
  return n.replace(/[#*]?\d[\d\-./]*/g, ' ').replace(/\b(montreal|laval|quebec|toronto|paris|qc|on|ca|fr|inc|ltd|ltee|canada)\b/g, ' ').replace(/[^a-z&+ ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ') || n.slice(0, 20);
}
const MEM = 'allin:classement';
const memoire = () => { try { return JSON.parse(localStorage.getItem(MEM)) || {}; } catch { return {}; } };
/** Retient une correction : la prochaine fois, ce marchand ira directement au bon endroit. */
export function retenir(lib, cat) { const m = memoire(); m[marchand(lib)] = cat; try { localStorage.setItem(MEM, JSON.stringify(m)); } catch { /* pas grave */ } }

const PREFIXE = /^(achat|purchase|contactless interac purchase|interac purchase|visa debit purchase|carte \d{2}\/\d{2}(\/\d{2,4})?|prlv sepa|prelevement|vir(ement)? sepa (re[cç]u )?|pos|sq \*|tst\*|paypal \*)\s*[-:]?\s*(\d{4,}\s+)?/i;
const joli = brut => { const lib = brut.replace(PREFIXE, '') || brut, s = lib.replace(/\s{2,}/g, ' ').replace(/\s+[#*]?\d{3,}[\d-]*.*$/, '').trim() || lib; return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-/&'(.])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()) : s; };

export function classer(ops) {
  const m = memoire();
  return ops.map(o => {
    const n = norm(o.libelle), mq = MARQUES.find(([, r]) => r.test(n)), k = marchand(o.libelle), out = { ...o, nom: mq ? mq[0] : joli(o.libelle), marque: !!mq };
    if (m[k]) return { ...out, cat: m[k], sur: true };
    if (o.sens === 'credit') { const ig = REGLES[0][1].test(n), r = REV.find(([, x]) => x.test(n)); return { ...out, cat: ig ? 'ignorer' : r ? r[0] : 'other_income', sur: ig || !!r }; }
    if (mq) return { ...out, cat: 'subscriptions', sur: true };
    const r = REGLES.find(([, x]) => x.test(n)); return { ...out, cat: r ? r[0] : 'other_expense', sur: !!r };
  });
}

// ── 4. Abonnements ─────────────────────────────────────────────
const jours = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/** existants : noms déjà dans tes abonnements. Renvoie les nouveaux à proposer. */
export function abonnements(ops, existants = []) {
  const deja = new Set(existants.map(marchand)), g = {};
  ops.filter(o => o.sens === 'debit' && o.cat !== 'ignorer').forEach(o => (g[o.marque ? norm(o.nom) : marchand(o.libelle)] ||= []).push(o));
  return Object.values(g).map(l => {
    l.sort((a, b) => a.date < b.date ? -1 : 1);
    const last = l.at(-1), marque = l[0].marque;
    const regulier = l.length > 1 && l.slice(1).every((o, i) => { const d = jours(l[i].date, o.date); return d >= 26 && d <= 35 && Math.abs(o.montant - l[i].montant) <= Math.max(1, l[i].montant * .06); });
    if (!(marque || (regulier && !['food', 'housing', 'transport'].includes(last.cat)))) return null;
    const d = new Date(last.date + 'T12:00:00Z'), j = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(Math.min(j, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
    return { nom: last.nom, montant: last.montant, prochain: d.toISOString().slice(0, 10), vu: l.length, raison: regulier ? `payé ${l.length} mois de suite` : 'service connu', sur: regulier || marque, deja: deja.has(marchand(last.nom)) || deja.has(norm(last.nom)) };
  }).filter(Boolean);
}
