-- Vision et anti-vision : une ligne par personne. Ne touche à aucune donnée existante.
create table if not exists vision (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table vision enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'vision' and policyname = 'vision_owner') then
    create policy vision_owner on vision for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;
grant select, insert, update, delete on vision to authenticated;
