-- Versements automatiques aux vendeurs : fin des « demandes de versement ». 15 déc. 2026.
-- Ezial Pro n'affiche plus de bouton « Demander un paiement » : chaque vente est versée automatiquement
-- (payouts_prepare_due / payouts-dispatch, inchangés). Cette migration ferme l'ancien circuit manuel pour
-- qu'une ancienne demande ne puisse pas provoquer un double versement :
--   1. request_seller_payout() refuse toute demande avec un message clair (conservée, pas supprimée, pour que
--      d'anciennes versions du site en cache affichent ce message au lieu d'une erreur technique) ;
--   2. les anciennes notifications admin « demande de versement » sont marquées lues (rien n'est supprimé) ;
--   3. record_seller_payout() (versement saisi à la main par un admin, non rattaché aux ventes) est refusé tant
--      que les versements automatiques sont activés (payment_settings.payouts_enabled) ; versements automatiques
--      éteints, le reste dû déduit aussi les versements automatiques en cours ;
--   4. garde-fous d'unicité : une seule ligne « vente » par part de commande, une seule ligne « versé » par
--      versement automatique (aucun doublon en production le 15 déc. 2026 ; la migration s'arrête sinon).
-- Paiements clients inchangés. Idempotent. Retour : versements-automatiques-vendeurs-retour.sql.
begin;

create or replace function public.request_seller_payout(p_shop_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  -- versements-automatiques-vendeurs : plus de demande, chaque vente est versée automatiquement.
  raise exception 'Les versements sont automatiques : aucune demande n''est nécessaire. Suivez-les dans Finances.' using errcode = 'P0001';
end;
$function$;
revoke all on function public.request_seller_payout(uuid) from public, anon;
grant execute on function public.request_seller_payout(uuid) to authenticated;

update public.admin_notifications set is_read = true where type = 'seller_payout_request' and not coalesce(is_read, false);

create or replace function public.record_seller_payout(p_shop_id uuid, p_amount integer)
returns public.seller_transactions language plpgsql security definer set search_path = '' as $function$
declare
  v_net integer;
  v_already_paid integer;
  v_in_progress integer;
  v_remaining integer;
  v_row public.seller_transactions;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'Seuls les administrateurs peuvent enregistrer un versement.';
  end if;

  -- versements-automatiques-vendeurs : un versement manuel n'est rattaché à aucune vente ; tant que les
  -- versements automatiques sont actifs, il s'ajouterait à eux (double versement).
  if exists (select 1 from public.payment_settings s where s.id and s.payouts_enabled) then
    raise exception 'Les versements automatiques sont actifs : un versement manuel provoquerait un double versement.' using errcode = 'P0001';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Le montant du versement doit être positif.';
  end if;

  -- Net dû = ventes moins la commission enregistrée sur chaque commande au
  -- moment de la vente (10 % Free, 8 % Ezial Plus), jamais un taux fixe.
  select coalesce(round(sum(coalesce(os.net_amount, os.subtotal - os.commission_amount))), 0)::integer
  into v_net
  from public.order_shops os
  where os.shop_id = p_shop_id;

  -- Versé : versements manuels et automatiques réussis (payouts_record_result écrit aussi une ligne « payout »).
  select coalesce(sum(st.net_amount), 0) into v_already_paid
  from public.seller_transactions st
  where st.shop_id = p_shop_id and st.type = 'payout' and st.status = 'paid';

  -- Versements automatiques encore en cours (pas encore de ligne « payout »).
  select coalesce(sum(p.amount), 0) into v_in_progress
  from public.seller_payouts p
  where p.shop_id = p_shop_id and p.status in ('scheduled', 'processing', 'unknown', 'blocked');

  v_remaining := v_net - v_already_paid - v_in_progress;

  if p_amount > v_remaining then
    raise exception 'Le montant dépasse le solde restant dû à la boutique (% FCFA).', v_remaining;
  end if;

  insert into public.seller_transactions (shop_id, type, gross_amount, commission_amount, net_amount, status)
  values (p_shop_id, 'payout', 0, 0, p_amount, 'paid')
  returning * into v_row;

  return v_row;
end;
$function$;
revoke all on function public.record_seller_payout(uuid, integer) from public, anon;
grant execute on function public.record_seller_payout(uuid, integer) to authenticated;

do $uniq$
begin
  if exists (select 1 from public.seller_transactions where type = 'sale' and order_shop_id is not null
              group by order_shop_id having count(*) > 1) then
    raise exception 'Plusieurs lignes « vente » pour une même part de commande : à examiner avant cette migration. Rien n''a été modifié.';
  end if;
  if exists (select 1 from public.seller_transactions where type = 'payout' and payout_id is not null
              group by payout_id having count(*) > 1) then
    raise exception 'Plusieurs lignes « versé » pour un même versement automatique : à examiner avant cette migration. Rien n''a été modifié.';
  end if;
end $uniq$;
create unique index if not exists seller_transactions_one_sale_per_part
  on public.seller_transactions (order_shop_id) where type = 'sale' and order_shop_id is not null;
create unique index if not exists seller_transactions_one_ledger_per_payout
  on public.seller_transactions (payout_id) where type = 'payout' and payout_id is not null;

commit;

-- Vérification (4 lignes « ok » à true) :
select 'demande refusée' as controle, position('versements-automatiques-vendeurs' in pg_get_functiondef('public.request_seller_payout(uuid)'::regprocedure)) > 0 as ok
union all select 'versement manuel gardé', position('versements-automatiques-vendeurs' in pg_get_functiondef('public.record_seller_payout(uuid,integer)'::regprocedure)) > 0
union all select 'une vente par part', to_regclass('public.seller_transactions_one_sale_per_part') is not null
union all select 'un versé par versement', to_regclass('public.seller_transactions_one_ledger_per_payout') is not null;
