-- ============================================================================
-- All In — 30 déc. 2026 — page Focus
-- focus_sessions : sessions de travail envoyées par Focus50 (Mac et iPhone).
-- Idempotent, n'ajoute qu'une table. À exécuter une fois dans
-- Supabase → SQL Editor.
-- ============================================================================

create table if not exists focus_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source      text not null check (source in ('mac', 'iphone')),
  external_id text not null,               -- id de la session dans Focus50
  task_key    text not null,               -- id de la tâche dans Focus50
  task_title  text not null,
  task_type   text,
  project     text,
  task_done   boolean not null default false,
  started_at  timestamptz not null,
  ended_at    timestamptz not null,
  seconds     integer not null check (seconds > 0),
  created_at  timestamptz not null default now(),
  -- Renvoyer les mêmes sessions les met à jour, sans doublon.
  unique (user_id, source, external_id)
);
alter table focus_sessions enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename='focus_sessions' and policyname='focus_sessions_owner') then
    create policy focus_sessions_owner on focus_sessions
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;

grant select, insert, update, delete on focus_sessions to authenticated;

create index if not exists focus_sessions_user_start on focus_sessions (user_id, started_at desc);
