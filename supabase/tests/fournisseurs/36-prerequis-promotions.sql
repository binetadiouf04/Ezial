-- Banc : prérequis des campagnes promotionnelles telles qu'en production (promotions-1, -2 et -4 de docs/sql, appliquées
-- ensuite par run.sh). Le banc n'avait qu'un bouchon de promotion_apply_to_order et de validate_promo_code (noms de
-- paramètres différents) et pas d'ancienne table promo_codes : on les remplace ici, sans toucher au reste.
-- Empreintes obtenues après promotions-1/2/4 (md5 sans « \r ») = production au 15 déc. 2026 :
-- promotion_compute 8fa5f4e5…, promotion_apply_to_order 7dec0f73…, promotions_preview a7b1220e….
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(), code text, discount_type text, discount_value numeric, min_order_amount integer,
  start_date timestamptz, end_date timestamptz, is_active boolean, created_at timestamptz default now(), updated_at timestamptz default now());
do $$
begin
  if to_regprocedure('ezial_private.promotion_apply_to_order(uuid,text,integer)') is not null
     and position('promotion_compute' in pg_get_functiondef('ezial_private.promotion_apply_to_order(uuid,text,integer)'::regprocedure)) = 0 then
    drop function ezial_private.promotion_apply_to_order(uuid, text, integer);
  end if;
  if to_regprocedure('public.validate_promo_code(text,integer)') is not null
     and position('p_code' in pg_get_functiondef('public.validate_promo_code(text,integer)'::regprocedure)) = 0 then
    drop function public.validate_promo_code(text, integer);
    create function public.validate_promo_code(p_code text, p_subtotal integer) returns jsonb language sql
      as $f$ select jsonb_build_object('valid', false, 'message', 'Code promo invalide.') $f$;
  end if;
end $$;
