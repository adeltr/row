-- ============================================================================
-- All In — 21 déc. 2026
-- 1. weigh_ins : historique des pesées (date, poids) demandé par l'app.
--    Rétrocompatible : c'est une VUE sur body_weight_logs (table déjà utilisée
--    par Nutrition et Gym), donc une seule source de vérité, aucune donnée
--    déplacée. security_invoker = la RLS de body_weight_logs s'applique.
-- 2. Quelques produits de marque courants dans la base locale (repli si
--    Open Food Facts ne répond pas), dont Nutella.
-- Idempotent. À exécuter une fois dans Supabase → SQL Editor (après
-- 20261215_allin_ameliorations.sql).
-- ============================================================================

create or replace view weigh_ins
  with (security_invoker = true) as
select id,
       user_id,
       date,
       case when unit in ('lb', 'lbs') then round(weight * 0.453592, 1) else weight end as weight_kg
  from body_weight_logs;

grant select on weigh_ins to authenticated;

-- Produits de marque (valeurs pour 100 g, étiquettes Canada/France)
insert into foods (user_id, name, aliases, calories_per_100g, protein_g, carbs_g, fat_g, fiber_g, default_portion_g, is_custom)
select null, v.name, v.aliases::jsonb, v.kcal, v.p, v.c, v.f, v.fib, v.portion, false
from (values
  ('Nutella',                    '["nutella","pâte à tartiner","pate a tartiner","ferrero"]', 539, 6.3, 57.5, 30.9, 3.4, 15),
  ('Beurre d''arachide (Kraft)', '["peanut butter","beurre de cacahuète","kraft"]',          600, 24,  20,   48,   6,   32),
  ('Coca-Cola (classique)',      '["coke","coca","coca cola"]',                               42, 0,   10.6, 0,    0,   355)
) as v(name, aliases, kcal, p, c, f, fib, portion)
where not exists (select 1 from foods f where f.user_id is null and lower(f.name) = lower(v.name));
