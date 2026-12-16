-- ============================================================================
-- All In — Améliorations du 15 déc. 2026
-- Poids automatique, cible adaptative, favoris aliments, aliments 0 kcal,
-- habitude RUN / CARDIO 5 km, séances natation, intervalles running.
--
-- Idempotent : peut être ré-exécuté sans risque. Aucune donnée existante n'est
-- supprimée ; seules des colonnes / tables sont AJOUTÉES (sauf le renommage
-- de l'habitude « RUN » demandé).
-- À exécuter une fois dans Supabase → SQL Editor.
-- ============================================================================

-- ── 1 & 2. Profil nutrition : poids + cible adaptative ──────────────────────
alter table nutrition_profile add column if not exists weight_updated_at   date;
alter table nutrition_profile add column if not exists calorie_adjust_kcal integer not null default 0;
alter table nutrition_profile add column if not exists last_adaptive_check date;
alter table nutrition_profile add column if not exists adaptive_history    jsonb   not null default '[]'::jsonb;
alter table nutrition_profile add column if not exists goal_weight_kg      numeric default 90;

-- Historique des pesées : on réutilise body_weight_logs (déjà alimentée par la
-- page Gym). Index pour les lectures par date.
create index if not exists body_weight_logs_user_date on body_weight_logs (user_id, date desc);

-- ── 4. Aliments favoris ─────────────────────────────────────────────────────
create table if not exists food_favorites (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  food_id    uuid not null references foods(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, food_id)
);
alter table food_favorites enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename='food_favorites' and policyname='food_favorites_owner') then
    create policy food_favorites_owner on food_favorites
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;

-- Provenance des aliments importés (Open Food Facts)
alter table foods add column if not exists source      text;
alter table foods add column if not exists external_id text;

-- Aliments à 0 kcal (globaux)
insert into foods (user_id, name, aliases, calories_per_100g, protein_g, carbs_g, fat_g, fiber_g, default_portion_g, is_custom)
select null, v.name, v.aliases::jsonb, v.kcal, 0, v.carbs, 0, 0, v.portion, false
from (values
  ('Coca-Cola Zéro',        '["coca zero","coke zero","coca-cola zero sugar"]', 0.3, 0.0, 355),
  ('Pepsi Max / Zéro',      '["pepsi zero","pepsi max"]',                       0.4, 0.0, 355),
  ('Coca-Cola Light / Diète','["diet coke","coca light","coke diète"]',         0.4, 0.0, 355),
  ('Eau gazeuse',           '["eau pétillante","sparkling water","perrier"]',  0,   0.0, 500),
  ('Eau',                   '["water","eau plate"]',                            0,   0.0, 500),
  ('Café noir',             '["black coffee","espresso","café filtre"]',        2,   0.0, 250),
  ('Thé (sans sucre)',      '["tea","thé vert","thé noir","tisane"]',           1,   0.2, 250),
  ('Boisson énergisante zéro','["red bull zero","monster zero"]',              1,   0.3, 355)
) as v(name, aliases, kcal, carbs, portion)
where not exists (select 1 from foods f where f.user_id is null and lower(f.name) = lower(v.name));

-- ── 5. Habitude RUN → « RUN / CARDIO 5 km » ─────────────────────────────────
-- Le type d'activité choisi en cochant l'habitude est stocké dans habit_logs.notes.
update habits
   set name = 'RUN / CARDIO 5 km'
 where name ~* '^\s*(run|running|course)\M'
   and name !~* 'cardio';

-- ── 8a. Séances de natation ─────────────────────────────────────────────────
create table if not exists swim_sessions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  date             date not null,
  pool_length_m    integer not null default 25 check (pool_length_m > 0),
  -- [{series:10, lengths:4, stroke:'crawl'|'brasse'|'dos'|'alterne', rest_sec:30}]
  sets             jsonb not null default '[]'::jsonb,
  total_distance_m integer not null default 0,
  duration_sec     integer,
  pace_sec_per_100m integer,
  calories_burned  integer,
  notes            text,
  created_at       timestamptz not null default now()
);
alter table swim_sessions enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename='swim_sessions' and policyname='swim_sessions_owner') then
    create policy swim_sessions_owner on swim_sessions
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;

create index if not exists swim_sessions_user_date on swim_sessions (user_id, date desc);

-- ── 8b. Running : intervalles (Norwegian 4x4, marche inclinée tapis…) ───────
alter table running_sessions add column if not exists intervals    jsonb default '[]'::jsonb;
alter table running_sessions add column if not exists workout_kind text;  -- 'free' | 'norwegian_4x4' | 'incline_walk' | 'custom_intervals'

-- Ajout du type « incline_walk » (marche inclinée) à la contrainte run_type
do $$
declare c text;
begin
  select conname into c
    from pg_constraint
   where conrelid = 'running_sessions'::regclass
     and contype = 'c'
     and pg_get_constraintdef(oid) ilike '%run_type%';
  if c is not null then
    execute format('alter table running_sessions drop constraint %I', c);
  end if;
  alter table running_sessions add constraint running_sessions_run_type_check
    check (run_type in ('easy','long','tempo','threshold','intervals',
                        'recovery','race','fartlek','hill_repeats','incline_walk'));
end $$;
