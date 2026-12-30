-- ============================================================================
-- All In — 31 déc. 2026 — sommeil, santé du jour, total nutrition, sources
-- Idempotent. N'efface et ne modifie aucune donnée : ajoute 3 tables et des
-- colonnes vides. source vide = saisi dans All In.
-- ============================================================================

-- Une nuit par date de réveil
create table if not exists sleep_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date       date not null,
  bed_time   time,
  wake_time  time,
  hours      numeric,
  source     text,
  created_at timestamptz not null default now(),
  unique (user_id, date)
);

-- Pas, fréquence cardiaque au repos, variabilité : une ligne par jour
create table if not exists daily_health (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date       date not null,
  steps      integer,
  resting_hr numeric,
  hrv        numeric,
  source     text,
  created_at timestamptz not null default now(),
  unique (user_id, date)
);

-- Total du jour, pour les jours sans repas détaillés dans meal_logs
create table if not exists nutrition_days (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date       date not null,
  calories   numeric,
  protein_g  numeric,
  source     text,
  created_at timestamptz not null default now(),
  unique (user_id, date)
);

do $$
declare t text;
begin
  foreach t in array array['sleep_logs', 'daily_health', 'nutrition_days'] loop
    execute format('alter table %I enable row level security', t);
    if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_owner') then
      execute format('create policy %I on %I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t || '_owner', t);
    end if;
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;

alter table workout_logs      add column if not exists source text;
alter table running_sessions  add column if not exists source text;
alter table swim_sessions     add column if not exists source text;
alter table stretching_logs   add column if not exists source text;
alter table body_weight_logs  add column if not exists source text;
alter table habit_logs        add column if not exists source text;
alter table cash_flow_entries add column if not exists source text;
alter table yearly_objectives add column if not exists source text;
alter table yearly_objectives add column if not exists target_value text;
alter table yearly_objectives add column if not exists result text;

-- Une séance passée peut n'avoir qu'une durée ou qu'une distance
alter table running_sessions alter column distance_km  drop not null;
alter table running_sessions alter column duration_sec drop not null;

-- Une durée importée garde ses décimales (rien n'est arrondi)
alter table workout_logs    alter column duration_min type numeric;
alter table stretching_logs alter column duration_min type numeric;
