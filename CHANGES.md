# Verre et page Bilan — 30 déc. 2026

Aucune migration SQL.

- **Correctif Gym :** les séries saisies en mode Libre après 19 h (heure de Montréal) sont enregistrées le bon jour et n'effacent plus celles du même exercice saisies plus tôt. Les séries de programme gardent tous leurs champs.
- **Style verre** (`css/glass.css`, chargé après `ios.css`) : photo plein écran + voile, une seule couche floutée, police Manrope, palette blanc / #6B93FF / #3DD0FF / #FF8A6E. Opaque si transparence réduite ou contraste élevé, immobile si animations réduites. Rail à gauche sur ordinateur.
- **Photo de fond** (`js/photo-fond.js`) : menu du compte → « Changer la photo de fond ». Reste sur l'appareil ; le voile s'ajuste au contraste. Fond par défaut généré : `img/fond.jpg`.
- **Page Bilan** (`bilan.html`, `js/pages/bilan.js`, `js/bilan-data.js`), lecture seule : Force, Séances, Calendrier, Année, Nutrition, Argent, Objectifs, Données. Une carte sans donnée réelle n'est pas affichée. Le muscle est déduit du nom de l'exercice.
- Bilan s'ouvre depuis l'icône en haut, à côté du compte et du thème. Marges de 16 px, titres de carte et de section identiques sur toutes les pages, textes en français.
- Non couverts faute de source : sommeil, fréquence cardiaque au repos, VFC, VO2 max, tracé GPS, calendrier.

---

# Style iOS et fondations — 30 déc. 2026

Aucune migration SQL à exécuter pour cette mise à jour.

**Fondations**
- CSS et JavaScript sortis des pages : `css/pages/*.css`, `js/pages/*.js`.
- `css/ios.css` : un seul thème partagé (couleurs système, sombre et clair), chargé après la feuille de chaque page. Remplace le CSS injecté par `js/bottom-nav.js`.
- Supabase JS 2.121.0 et la police Inter servis par l'app (`js/vendor/`, `fonts/`), sans CDN.
- `sw.js` : réseau d'abord, cache hors ligne ou si le réseau dépasse 2,5 s ; données toujours lues sur le réseau.
- `js/local-cache.js` : dernier état connu, pour l'affichage immédiat seulement ; effacé à la déconnexion.

**Interface**
- Grand titre, barre d'onglets à icônes dessinées, contrôles segmentés, coches rondes, onglets en français.
- Carte « Aujourd'hui » (`js/today-card.js`) : anneaux calories / protéines / habitudes, eau, poids, séance.
- `js/ios-ui.js` : infobulle commune aux graphiques de poids, natation et course ; chiffres qui défilent.
- Respect du réglage « réduire les animations ».

**Corrections**
- Gym : la date et la rotation suivent l'heure de Montréal.
- Gym : plantage à l'ouverture quand Stretching était le dernier onglet utilisé.
- Tapes rapides sur les boutons + / − qui étaient ignorées.
# Page Focus — 30 déc. 2026

**À faire une fois : exécuter `supabase/migrations/20261230_focus_sessions.sql` dans Supabase → SQL Editor.** Elle ajoute une table, rien d'autre.

- Nouvelle page `focus.html` (onglet Focus) : temps total et comparaison avec la période d'avant, temps par jour ou par semaine, temps moyen par type de tâche, log, Mac et iPhone réunis.
- Les sessions arrivent de Focus50 par un lien `focus.html#import=…`, à confirmer sur la page. Un renvoi met à jour sans doublon.
- `sw.js` : cache v9.

---

# Correctifs du 21 déc. 2026 — profil, pesées, natation, recherche, routine, UX

## 31 décembre 2026 (4) — « Profil non chargé » sur iPhone (détail 12)

- Cause : quand ton poids est identique à celui d'il y a 7 jours, l'app ajoutait une classe CSS vide à l'écart de poids. Safari refuse ça (« The string did not match the expected pattern »), et l'erreur passait pour un profil non chargé.
- Corrigé, et une erreur d'affichage ne fait plus passer le profil pour « non chargé ».

## 31 décembre 2026 (3) — « Profil non chargé »

- L'identité vient de la session gardée sur l'appareil : une réponse perdue du serveur de connexion ne bloque plus la page et ne déconnecte plus.
- Le profil ne fait plus trois essais en plus de ceux de supabase-js : si Supabase est injoignable, le message arrive en quelques secondes au lieu d'un chargement sans fin.
- Une mise à jour du profil qui échoue (poids récent, calcul du dimanche) n'empêche plus d'afficher le profil.
- Message d'erreur en clair (connexion, VPN, session expirée).

## 31 décembre 2026 — saisie au passé, import CSV, Bilan par mois et par année

**À exécuter une fois dans Supabase → SQL Editor : `supabase/migrations/20261231_saisie_import.sql`.** Ajoute `sleep_logs`, `daily_health`, `nutrition_days`, des colonnes `source`, et autorise une durée ou une distance vide. N'efface rien. Sans elle, l'app marche, mais ni sommeil, ni pas, ni import.

- **Bilan › Mois et Année** : toutes les années, comparaison au mois d'avant et au même mois l'an dernier. Un mois vide affiche « sans données », jamais zéro. Un jour d'habitudes « suivi » = au moins une habitude notée.
- **Bilan › Séances, Calendrier, Mois** : bouton Ajouter ; toucher un jour ou une séance pour voir, modifier ou supprimer.
- **Champ date** : Gym › Libre, Stretching, eau, compléments. Sommeil, pas et cœur dans Santé › Semaine.
- **Bilan › Données › Importer des CSV** : type reconnu par les titres, aperçu, conflits au choix, rapport ligne par ligne, réimport sans doublon.
- **Finances › Flux › Importer un CSV** : les totaux d'argent s'importent aussi d'ici. Même base que Bilan (`cash_flow_entries`), donc aucun doublon entre les deux.
- Une course à une allure impossible (plus de 25 min/km) garde sa valeur, mais ne compte ni dans les allures ni dans les records.

## 30 décembre 2026 (2) — fenêtres en verre

- Toutes les fenêtres (import de relevé, vision, habitudes, dépenses, livres, gym, eau) passent en verre, avec un contraste mesuré d'au moins 4,5:1 dans les deux thèmes. Fond uni si le téléphone réduit la transparence.
- La barre du bas ne cache plus les boutons « Enregistrer » (Gym, Finances, Lecture) ; « Nouvel aliment » ne déborde plus.
- Un seul style de bouton principal. Fenêtres et messages encore en anglais traduits.

## 30 décembre 2026 — relevés PDF, routine en un geste, vision

- **Routine** : la liste du jour est en premier. Un toucher coche, un second décoche. Bandeau des 7 derniers jours pour rattraper un oubli, « Tout cocher », type de cardio en pastilles sous la ligne (plus de fenêtre). La case change tout de suite ; en cas d'échec elle revient en arrière avec un message. L'ancienne grille est dans « Historique jour par jour ».
- **Finances** : « Importer un relevé PDF » (Flux et Abonnements). Lecture sur l'appareil avec pdf.js, classement par marchand, corrections retenues sur l'appareil, abonnements repérés, contrôle du total avec le solde du relevé, doublons écartés, annulation possible. Import bloqué si le taux de change manque.
- **Bilan › Objectifs** : vision, anti-vision, piège, « ce à quoi je dis non ». Modifiable, ou importable depuis un fichier privé.
- **À exécuter dans Supabase** : `supabase/migrations/20261231_vision.sql` (crée la table `vision`, ne touche à rien d'autre). Sans elle, la vision reste sur l'appareil.

## À faire une fois
1. Exécuter dans Supabase → SQL Editor, dans l'ordre : `20261215_allin_ameliorations.sql` (si pas déjà fait) puis `20261221_weigh_ins_nutella.sql`.
2. Fusionner cette branche dans la branche de production Vercel (`main`). La 1re série d'améliorations (commit 5fd3a30) n'avait jamais été fusionnée dans `main`.

## Causes trouvées
- **Profil nutrition aux valeurs par défaut** : sur `main`, `loadProfile()` ignorait les erreurs Supabase et renvoyait `null` → l'UI affichait 70 kg / 170 cm / 2 000 kcal et pouvait les enregistrer. `.maybeSingle()` sans filtre utilisateur échoue aussi dès que plusieurs lignes sont visibles. Le service worker « cache-first » servait en plus d'anciens fichiers après chaque déploiement.
- **Routine** : la grille n'était chargée qu'à la fin d'un boot séquentiel, sans nouvel essai. Un 1er chargement raté laissait la grille vide jusqu'au clic sur « Load more ».

## Changements
- Open Food Facts : l'ancien endpoint `cgi/search.pl` répond **503** (vérifié le 21/12), d'où « Nutella : aucun résultat ». Le nouveau moteur `search.openfoodfacts.org` a été testé avec la vraie API : Nutella et Coca Zéro (0 kcal) sont trouvés. Les marques au format `xx:ferrero` sont nettoyées et les doublons supprimés.
- `js/nutrition-data.js` : `loadProfile` filtre sur `user_id`, lève une erreur au lieu de renvoyer `null`. Cible adaptative : objectif −0,7 kg/sem, écart converti en kcal (1 kg ≈ 7 700 kcal), borné à ±150 kcal, protéines 200 g fixes. Open Food Facts : search.openfoodfacts.org puis l'ancien endpoint en secours, délai max 9 s, cache. « Most used » calculé depuis le journal (90 j).
- `health.html` : cible recalculée en direct pendant la saisie du poids (carte Poids et modale Profil). Affichage de la cible en vigueur et de la date du dernier ajustement. Squelettes de chargement. Validation inline (profil, aliment perso à 0 kcal). Toasts de confirmation. Bouton « Réessayer » sur les erreurs (profil, journal, récap).
- Recherche d'aliments : Favoris en haut, puis base locale, puis Open Food Facts lancé automatiquement. Étoile sur chaque résultat. Quand le champ est vide : Favoris et Most used.
- Carte **Weekly summary** (ouverte par défaut) : poids début/fin, moyennes kcal/protéines, habitudes cochées par jour, projection 90 kg.
- `index.html` : la routine se charge en premier, en parallèle, avec un nouvel essai automatique, un squelette pendant le chargement, une erreur explicite avec « Réessayer » et des réponses obsolètes ignorées. Ajouts : barre « X / 10 habitudes », animation de la case, toast, `aria-label` par case. Une étape du boot qui échoue ne bloque plus le reste de la page.
- `gym.html` : onglet renommé **SWIMMING**. Le temps total accepte `mm:ss` (clavier texte).
- `js/bottom-nav.js` : onglet « Routine », `window.allinToast`, focus clavier visible, clavier numérique automatique sur les champs nombre, `prefers-reduced-motion`.
- `sw.js` : réseau d'abord pour les fichiers du site (cache = secours hors ligne), cache v7.
- Migration `20261221_weigh_ins_nutella.sql` : vue `weigh_ins (date, weight_kg)` sur `body_weight_logs` (rétrocompatible, RLS conservée). Ajout de Nutella et de 2 produits de marque à la base locale.

## Non fait / laissé tel quel (risque de casser l'existant)
- Bouton de navigation en bas sur desktop : la barre iOS existante est conservée telle quelle sur toutes les tailles (c'est la navigation actuelle).
- Squelettes Gym : seulement l'état de chargement existant (Strength/Stretching ne sont pas modifiés).
- Pas de refonte des couleurs/thème : on garde les tokens existants (mode sombre respecté).

---

# Améliorations All In — 15 déc. 2026

**⚠️ À faire une fois : exécuter `supabase/migrations/20261215_allin_ameliorations.sql` dans Supabase → SQL Editor.**
Migration idempotente : elle ajoute des colonnes/tables, ne supprime rien. Sans elle, l'app continue de
fonctionner (pesées, repas, courses s'enregistrent), mais la cible adaptative, les favoris et la natation
ne sont pas sauvegardés — une bannière le signale.

## 1. Poids automatique (Nutrition)
- Carte « Poids actuel » : valeur, date de dernière mise à jour, variation sur 7 j, mini-graphique (60 dernières pesées, ligne pointillée à 90 kg), saisie date + kg, historique avec suppression.
- Profil nutrition : champ « Poids actuel » + date de mise à jour + mini-graphique + historique.
- Les pesées utilisent `body_weight_logs` (déjà alimentée par la page Gym). La pesée la plus récente devient `nutrition_profile.weight_kg` (+ `weight_updated_at`) → la cible est recalculée immédiatement. Une pesée antidatée ne remplace pas le poids actuel.

## 2. Cible adaptative (chaque dimanche)
- Au premier chargement suivant un dimanche : moyenne des pesées de la semaine finissant ce dimanche vs la semaine précédente. Perte > 1 kg → +150 kcal ; perte < 0,3 kg → −150 kcal ; sinon inchangé. Jusqu'à 4 dimanches rattrapés.
- Cumul stocké dans `calorie_adjust_kcal`, historique (26 semaines) dans `adaptive_history`.
- Protéines fixes à 200 g/jour, lipides 25 % (ou valeur perso), glucides = le reste.
- « Raisonnement du calcul » détaille BMR (formule chiffrée), activité, objectif, ajustement adaptatif semaine par semaine, sport du jour, plancher 1200 kcal, macros.

## 3. Fuseau horaire
- Nouveau `js/tz.js` (America/Toronto) utilisé par Nutrition, Eau, Stack, Routine, habitudes, Gym (running, natation, stretching, séances), time-blocking et topbar. À 19 h à Montréal, le jour affiché reste le bon.

## 4. Aliments
- 0 kcal accepté (aliments perso) + 8 aliments 0 kcal ajoutés (Coca Zéro, Pepsi Zéro, eau, café, thé…).
- Recherche Open Food Facts (bouton 🌍 dans les résultats, API publique) → le produit est importé comme aliment perso.
- Favoris (☆) et Récents (dernière quantité mémorisée) : ajout en 2 clics via une feuille rapide (repas pré-choisi selon l'heure à Montréal).

## 5. Habitude « RUN / CARDIO 5 km »
- L'ancienne habitude « RUN… » est renommée (migration + au chargement). En la cochant : type d'activité optionnel (Course 5 km, Natation 1000 m, Vélo, Autre + texte libre), stocké dans `habit_logs.notes`, icône dans la grille.

## 6. Bug profil Nutrition
- `loadProfile()` lève une erreur au lieu de renvoyer `null` en cas d'échec réseau → plus de faux « profil vide ».
- Tant que le profil n'est pas chargé : état « Chargement du profil… », bouton profil/Enregistrer/pesée désactivés, cible affichée « — » (plus de 2000 kcal par défaut). En cas d'erreur : message + « Réessayer », aucune écriture.
- Correction d'un bug latent : l'onglet mémorisé était initialisé avant la déclaration des variables Nutrition.

## 7. Récap « Semaine » (onglet Intake → SEMAINE)
- Poids début/fin, variation, calories et protéines moyennes, jours loggés, habitudes cochées par jour (+ détail cardio), projection de la date d'atteinte de 90 kg (tendance des 28 derniers jours), explication de l'ajustement du dimanche. Navigation semaine par semaine.

## 8. Gym : Natation + Running
- Onglet **NATATION** : bassin (25 m par défaut), blocs séries × longueurs, nage par bloc, pause, temps total, distance/allure /100 m/calories (MET par nage × poids actuel), modèle « 10 × 4 longueurs, pause 30 s », historique + graphique de progression (distance / temps / allure).
- **Running** : type de séance Libre / Norwegian 4x4 / Marche inclinée tapis / Intervalles ; segments (répétitions, durée, vitesse, pente, récup) qui pré-remplissent distance et durée ; calories estimées selon le poids (ACSM vitesse + pente) ; graphique de progression.
- Coche automatique de RUN / CARDIO pour une séance natation ≥ 1000 m ou course ≥ 5 km.

## Divers
- Modales Intake au-dessus de la barre de navigation (le bouton Enregistrer était masqué).
- Toast non cliquable (il bloquait les clics une fois invisible).
- index.html : variables des objectifs déclarées avant le boot (erreur `_monthlyObjs` au chargement).
- Service worker `allin-v6` (nouveaux fichiers en cache, Open Food Facts jamais mis en cache).

---

# UX Overhaul — iOS-native Design System (2026-08-14)

No SQL changes. No new JS modules. Pure CSS/HTML/JS UI layer.

## Global changes (bottom-nav.js)
- iOS zoom prevention: `text-size-adjust: 100%`, `touch-action: manipulation`, `font-size: 16px !important` on all inputs
- `window.haptic()` via `navigator.vibrate()` wired across all tab/button interactions

## Per-page changes

### index.html
- Viewport: `maximum-scale=1.0, user-scalable=no`
- Goals tabs + Objectives tabs → iOS segmented control
- All modals (tb-modal, obj-modal, rt-modal) → bottom sheet with drag handle, slide-up animation, safe-area padding

### gym.html
- Viewport fix
- Gym tabs + Strength tabs → iOS segmented controls with slide-in panel animation + haptic
- PO modal → bottom sheet
- Stretching modals (routine, detail, stretch editor) → bottom sheet with safe-area padding
- Stretching session player (`#stchDetailModal`) → full-height panel `top:10vh` to `bottom:0`, flex layout, scrollable exercise list

### health.html
- Viewport fix
- Intake tabs → iOS segmented control with slide-in animation + haptic
- Water +/− buttons → haptic feedback
- Stack check buttons → spring scale animation + haptic
- Stack add form → replaced with trigger button + bottom sheet

### finance.html
- Viewport fix
- Top fin-tabs (OVERVIEW/CASH FLOW/ADVISOR) → iOS segmented control + slide-in animation + haptic
- Bottom bot-tabs (Net Worth/Subs/Orders/Wishlist) → haptic
- Cash Flow entry modal → bottom sheet on mobile
- Finance bottom-tabs repositioned above global nav (`bottom: calc(62px + env(safe-area-inset-bottom))`)
- 8 accordion sections in OVERVIEW: Recent Activity, 4 asset subcards, Subs add form, Orders add form, Wishlist add form — collapsed by default, state persisted to localStorage

### library.html
- Viewport fix
- Library tabs → iOS segmented control + slide-in animation + haptic
- Detail modal inner tabs → iOS segmented control + haptic
- Book add/edit modals → bottom sheet on mobile with drag handle, slide-up animation, safe-area padding

### auth.html
- Viewport fix + iOS zoom CSS
- Sign In / Sign Up segmented control → gold-tinted iOS style + haptic

### po-water.html
- Viewport fix

---

# Improvements Phase — Cash Flow, Advisor, Library, Integrations (2026-06-11)

## SQL migration
File: `supabase/migrations/20260611_improvements_finance_goals_library.sql`
Run once in Supabase SQL Editor.

Creates: `cash_flow_entries`, `cash_flow_monthly_snapshots`, `financial_advice_logs`, `books`, `book_notes`.  
Alters: `goals` table adds `linked_book_id` column.  
All tables have RLS (owner-only policies). Indexes on user+month, user+status, book_id.

## New JS modules

- `js/cashflow-data.js` — CRUD for cash flow entries + snapshots, savings rate, category breakdown, realtime subscription
- `js/financial-advisor.js` — rule-based health score (0–100), 6 rules, French messages, advice cache
- `js/library-data.js` — books CRUD + reading progress + book notes + stats + `loadBooksForObjective`

## index.html — Goals sub-tabs + Library integration

- 3 sub-tabs: **ROUTINE** (to-do + routine tracker) | **MONTHLY** (objectives) | **TIME BLOCKS** (time blocking)
- Tab state persisted to `localStorage('goals:active_tab')`
- Objective cards now show linked books count + titles (gold badge, e.g. `📚 2 books — Atomic Habits, Deep Work`)
- `time-blocking.js`: appends to `#tbContainer` inside the TIME BLOCKS panel (fallback to `.page` if absent)

## finance.html — Cash Flow + Advisor sub-tabs

Top-level tab bar: **OVERVIEW | CASH FLOW | ADVISOR**  
Tab state: `localStorage('finance_fin_tab')`. CASH FLOW and ADVISOR lazy-init on first click.

### OVERVIEW tab
- Net worth header now shows current month's cash flow net savings (green if positive, red if negative)

### CASH FLOW tab
- Month navigator (prev/next), 4 KPI cards (income, expenses, net savings, savings rate)
- Income list + expenses list with collapsible category groups
- SVG donut (category split) + SVG bar (6-month history) + top 5 categories
- Entry modal: direction, category, subcategory, name, amount, recurring toggle, notes
- Subscriptions auto-imported from the Subscriptions section (deduped by name)

### ADVISOR tab
- Health score gauge (0–100), animated SVG arc
- Run Analysis button → calls `analyzeMonth()` → 6 rules → insights + actions list in French
- Potential monthly savings estimate
- Advice history (last 6 months)

## library.html — New page

3 sub-tabs: **READING QUEUE | CURRENTLY READING | COMPLETED**

- **Queue**: book grid with category/sort/search filters, add/edit/delete, priority stars, difficulty badge, linked objective badge
- **Reading**: progress bar per book, page input, reading pace estimate, complete/notes actions
- **Completed**: 6 stat cards, SVG bar (books per month), category donut, rated list with takeaways
- **Book modal**: title, author, category, difficulty, pages, est. hours, priority, tags, link to objective
- **Mark complete modal**: star rating, key takeaways, personal notes
- **Book detail modal**: INFO tab + NOTES tab (add/edit/delete/export notes by type)
- Realtime subscription; objectives pre-loaded for linking dropdowns

## topbar.js

- Added LIBRARY pill (`📚`) linking to `library.html`

---

# Phase 3A-2 — Stretching tab (2026-06-03)

## SQL migration
File: `supabase/migrations/20260603_phase3a2_stretching.sql`  
Run in Supabase SQL Editor — idempotent (`ON CONFLICT DO NOTHING` on bucket insert).  
New tables: `stretch_routines`, `stretches`, `stretching_logs`.  
New Storage bucket: `stretch-photos` (private, owner-scoped policies).

## New JS module
`js/stretching-data.js` — full CRUD for routines + stretches + logs:
- `loadRoutines`, `loadRoutineWithStretches` (joined, ordered by `order_index`)
- `addRoutine`, `updateRoutine`, `deleteRoutine`
- `addStretch`, `updateStretch`, `deleteStretch`, `reorderStretches`
- `uploadStretchPhoto` — Canvas-compresses to 1080px JPEG, uploads to private bucket, stores storage path
- `getStretchPhotoUrl` — creates 1-hour signed URL on demand
- `deleteStretchPhoto` — removes from storage + nulls `photo_url`
- `loadStretchingLogs`, `addStretchingLog`, `deleteStretchingLog`
- `computeCurrentStreak(logs)` — pure function, consecutive days from today/yesterday
- `subscribeStretching(callback)` — realtime on all 3 tables

## gym.html — STRETCHING tab
- Replaces placeholder with full functional UI
- **Check-in card**: routine picker, duration (min), notes, LOG SESSION button, 5s undo toast, streak badge
- **Routines list**: cards with last-used date, ▶ view / ✎ edit / ✕ delete
- **+ NEW button**: slide-up modal (name + description)
- **Routine detail modal**: stretches list with photo thumbnails, ↑↓ reorder, edit, delete, + ADD STRETCH
- **Add/Edit stretch modal**: name, description, hold duration, photo upload with inline preview + remove
- **History section** (collapsible): 30-day calendar grid with green dots on logged days, click a day for detail, 4 stats (sessions/min this week + 30d)
- All data loads lazily on first tab activation (`_stchInit` flag)
- Photo URLs generated as signed URLs (private bucket) asynchronously after render

---

# Phase 3A-1 — Programs + Workout Player + History + Stats (2026-06-03)

## SQL migration
File: `supabase/migrations/20260603_phase3a1_programs.sql`  
Run in Supabase SQL Editor — idempotent (safe to re-run).  
New tables: `programs`, `program_sessions`, `program_exercises`, `program_schedules`, `user_active_programs`, `workout_logs`, `program_ratings`.  
Seeded official program: **"Sèche Essan — 7 semaines"** (`is_official=true`, 4 sessions, 8 superset pairs).

## New JS modules
- `js/programs-data.js` — full programs CRUD + schedule + copy + active program
- `js/workouts-data.js` — workout log start/finish, set logging, previous performance, history

## gym.html restructure
- 3 outer tabs: **STRENGTH | STRETCHING | RUNNING** (localStorage `gym:active_tab`)
- STRENGTH has 4 sub-tabs: **PROGRAMS | FREESTYLE | HISTORY | STATS** (localStorage `gym:strength_tab`)
- Active program banner shows today's session + Start Workout button
- All sub-tabs lazy-init on first visit

## PROGRAMS sub-tab
- Marketplace grid with goal/level/sort filters and search
- Program detail: sessions expandable, schedule mini-calendar, Copy + Set Active + Edit
- My Programs list with edit/delete/set-active
- Program editor: create/edit program, session editor overlay with exercises + weekly schedule

## Workout Player (Step 5)
- Full-screen overlay — `#wpOverlay`
- Exercise card with sets table (# | PREV | KG | REPS | ✓) — Hevy-style
- Previous performance pre-filled from last session
- Rest timer with green→yellow→red color shift, −30s / SKIP / +30s, vibration on complete
- Superset support: auto-switches to partner exercise, rest only after both done
- Auto-advance countdown (5s) after last set, with "Stay" option
- Finish modal: duration / sets / volume stats, feeling picker, notes, Save
- Entry from banner "Start Workout" and from "▶ Start" in session detail

## HISTORY sub-tab (Step 6)
- Paginated list of past workouts: date, session name, feeling emoji, duration, volume
- Detail view: all exercises with per-set weight/reps
- "Load more" pagination (20 per page)

## STATS sub-tab — PR Tracker (Step 7)
- Weight tracker was already present (from prior phase)
- PR Tracker: Epley 1RM (`weight × (1 + reps/30)`) per exercise
- Sortable: TOP 1RM / RECENT / A→Z
- SVG sparkline for each exercise (last 10 sessions)
- Handles both freestyle (`s.weight`) and workout-player (`s.weight_kg`) set formats

---

# Phase 2 Step 4 — NUTRITION tab full UI (2026-06-03)

Full nutrition tracker built inside `health.html` NUTRITION tab:
- Calorie ring: SVG circle progress, color-coded (green/amber/red vs target). Circumference r=50, dash=314.
- 3 macro bars: Protein (green), Carbs (blue), Fat (amber), each with % of target fill.
- Target breakdown panel (collapsible): BMR → TDEE → goal adj → gym bonus.
- Date navigator: prev/next day with localStorage-persisted `_nutDate`; next-day disabled when today.
- 4 meal slots (Breakfast/Lunch/Dinner/Snacks): collapsible, open state preserved across renders.
- Inline food picker per meal: search input → async `loadFoods()` autocomplete dropdown (debounced 220ms) → portion input → preview → confirm.
- "Add custom food" flow: from dropdown → modal → auto-selects new food in picker.
- Quick favorites: top 10 used foods (last 30 days) as chip buttons — clicking opens picker in first open meal.
- Weekly summary: SVG bar chart (7 days, target line, color-coded bars) + day labels + avg kcal/P/C/F.
- Nutrition profile modal: weight/height/age/sex/activity/goal + optional macro overrides.
- Smart target: Mifflin-St Jeor BMR + multiplier + goal adj + gym activity bonus (exercise_logs × 50 kcal/set).
- All data via `nutrition-data.js`. Realtime subscription on `meal_logs`. No profile → setup modal auto-opens.
- New modals: `nutProfileModalBg`, `nutCustomFoodModalBg`. Both close on background click.
- `_nutInited` lazy-init flag — nutrition JS only runs on first tab switch.
- No new files created in Step 4 — all UI added to `health.html`.

Food data source: pre-seeded `foods` table (SQL migration Step 1). ~140 global foods (CIQUAL/USDA approximate values).

---

# Phase 2 Step 3 — INTAKE tab restructure (2026-06-03)

Phase 2 Step 3 done — `health.html` now has STACK | WATER | NUTRITION tabs. NUTRITION tab is placeholder, Step 4 will build the full UI in next session.

Steps 1–3 complete. Step 4 (nutrition tab UI) not started.

---

# Phase 1 Setup Guide

## What Phase 1 adds

- Top nav: WATER removed, STACK renamed to INTAKE. Final order: GOALS · INTAKE · GYM · FINANCE.
- Goals page: "Plan Tomorrow" section removed. Only the TODAY list remains.
- Time Blocking: DAY / WEEK toggle. Week view shows 7 columns with per-day block placement and weekly navigation.
- Monthly & Yearly Objectives: new section between the TODO list and time blocking. Tabs for This Month / This Year, cascading expand (yearly → monthly → todos), auto-progress from linked todos.
- Routine Tracker: habit grid (last 30 days by default), streak indicators, challenge mode.

## Phase 1 one-time setup

### 1. Run the migration SQL

In Supabase Dashboard → SQL Editor → New query, paste the entire contents of:

```
supabase/migrations/20260602_phase1_objectives_habits.sql
```

Click **Run**. This creates:
- `monthly_objectives` table + RLS
- `yearly_objectives` table + RLS
- `habits` table + RLS
- `habit_logs` table + RLS (unique per habit+date)
- `day_notes` table + RLS
- `challenges` table + RLS
- Adds `linked_monthly_id` and `linked_yearly_id` columns to the existing `goals` table

### 2. No other dashboard changes needed

No new Storage buckets, no new Auth settings. Just run the migration and deploy.

---

# Phase 0 Setup Guide

## What Phase 0 does

Connects every page in the dashboard to Supabase for multi-user auth and cloud persistence. All data that was in localStorage is now in Supabase tables with row-level security (RLS), so each user only sees their own data.

---

## One-time setup steps

### 1. Create a Supabase project

Go to https://supabase.com → New project. Note your **Project URL** and **anon key** (Settings → API).

### 2. Configure credentials

```bash
cp js/config.example.js js/config.js
```

Edit `js/config.js` and fill in your values:

```js
export const SUPABASE_URL = 'https://YOUR_PROJECT_REF.supabase.co';
export const SUPABASE_ANON_KEY = 'your_anon_key_here';
```

The anon key is safe to commit — Supabase security comes from RLS, not key secrecy.

### 3. Run the migration SQL

In Supabase Dashboard → SQL Editor → New query, paste the entire contents of:

```
supabase/migrations/20260602_phase0_full_schema.sql
```

Click **Run**. This creates all tables, enables RLS, and sets owner-only policies.

> Do NOT run `migrations/001_time_blocks.sql` — the full schema migration already handles time_blocks correctly with user_id.

### 4. Configure Supabase Auth

In Supabase Dashboard → Authentication → URL Configuration:

- **Site URL**: `http://localhost:PORT` (or your deployed URL)
- **Redirect URLs**: same URL

In Authentication → Email → uncheck **Confirm email** (so users can sign in without email verification during development).

### 5. Set up Storage bucket for gym photos

In Supabase Dashboard → Storage → Create new bucket:

- **Name**: `gym-photos`
- **Public**: OFF (private — signed URLs are used)

Then run this in SQL Editor to add the storage policy:

```sql
create policy "gym_photos_all" on storage.objects
  for all using (bucket_id = 'gym-photos' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'gym-photos' and auth.uid()::text = (storage.foldername(name))[1]);
```

### 6. Serve the project

Open the files via a local HTTP server (not `file://` — ESM imports require HTTP):

```bash
# Python
python3 -m http.server 8080

# Or any static file server
npx serve .
```

Then open `http://localhost:8080`.

---

## Files changed in Phase 0

| File | Change |
|------|--------|
| `js/config.js` | New — Supabase credentials (gitignored) |
| `js/config.example.js` | New — template for config.js |
| `js/supabase.js` | New — singleton Supabase client, exposes `window.__supabase` |
| `js/auth.js` | New — `requireAuth()` guard, redirects to auth.html if not logged in |
| `auth.html` | New — sign in / sign up page |
| `js/user-menu.js` | New — avatar + sign out dropdown |
| `js/goals-data.js` | New — goals CRUD + realtime |
| `js/stack-data.js` | New — supplement stack CRUD + realtime |
| `js/water-data.js` | New — water profile + daily log + realtime |
| `js/gym-data.js` | New — exercises, logs, weights, photos, split rotation + realtime |
| `js/finance-data.js` | New — assets, activity, history, subs, wishlist, orders |
| `index.html` | Refactored — auth guard, Supabase-backed goals |
| `health.html` | Refactored — auth guard, Supabase-backed supplement stack |
| `po-water.html` | Refactored — auth guard, Supabase-backed water tracking |
| `gym.html` | Refactored — auth guard, Supabase-backed gym data + Storage photos |
| `finance.html` | Refactored — auth guard, Supabase-backed finance data |
| `topbar.js` | Updated — reads from `window.__rowProgress`, water+1 writes to Supabase |
| `time-blocking.js` | Updated — uses `window.__supabase` instead of hardcoded credentials |
| `sync.js` | Deleted — replaced by per-table data modules |
| `supabase/migrations/20260602_phase0_full_schema.sql` | New — complete schema |

---

## Architecture notes

- All pages use `<script type="module">` with top-level `await requireAuth()` as the first gatekeeper
- `window.__supabase` is exposed for non-module scripts (topbar.js, time-blocking.js)
- `window.__rowProgress` carries live progress counts; pages dispatch `rowprogress` CustomEvent when counts change
- Gym photos are stored in Supabase Storage (`gym-photos` bucket); URLs are signed
- Gym gyms/days config stays in localStorage (config-level, not user data)
- Finance tab preference (`finance_active_tab`) and currency selection (`nw_currency`) stay in localStorage (UI prefs)
