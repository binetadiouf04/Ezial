-- Retour arrière de versements-automatiques-vendeurs.sql : définitions de production du 15 déc. 2026
-- (demande de versement notifiant les admins, versement manuel sans garde), index d'unicité retirés.
-- Les notifications marquées lues le restent. Idempotent.
begin;

drop index if exists public.seller_transactions_one_sale_per_part;
drop index if exists public.seller_transactions_one_ledger_per_payout;

CREATE OR REPLACE FUNCTION public.request_seller_payout(p_shop_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner_id uuid;
  v_shop_name text;
  v_balance numeric;
begin
  select owner_id, name into v_owner_id, v_shop_name from public.shops where id = p_shop_id;
  if v_owner_id is null or v_owner_id <> auth.uid() then
    raise exception 'Accès refusé.';
  end if;

  select coalesce(sum(net_amount), 0) into v_balance
  from public.seller_transactions
  where shop_id = p_shop_id and type = 'sale' and status = 'available';

  if v_balance <= 0 then
    raise exception 'Aucun solde disponible à demander.';
  end if;

  perform public.notify_admins(
    'seller_payout_request',
    'Le vendeur ' || coalesce(v_shop_name, '') || ' demande le paiement de son solde disponible (' || v_balance || ' FCFA)',
    '/pro/admin/finances/' || p_shop_id,
    null, null, null, p_shop_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_seller_payout(p_shop_id uuid, p_amount integer)
 RETURNS seller_transactions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_is_admin boolean;
  v_net integer;
  v_already_paid integer;
  v_remaining integer;
  v_row public.seller_transactions;
begin
  select exists (select 1 from public.admins a where a.user_id = auth.uid()) into v_is_admin;
  if not v_is_admin then
    raise exception 'Seuls les administrateurs peuvent enregistrer un versement.';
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

  select coalesce(sum(st.net_amount), 0) into v_already_paid
  from public.seller_transactions st
  where st.shop_id = p_shop_id and st.type = 'payout' and st.status = 'paid';

  v_remaining := v_net - v_already_paid;

  if p_amount > v_remaining then
    raise exception 'Le montant dépasse le solde restant dû à la boutique (% FCFA).', v_remaining;
  end if;

  insert into public.seller_transactions (shop_id, type, gross_amount, commission_amount, net_amount, status)
  values (p_shop_id, 'payout', 0, 0, p_amount, 'paid')
  returning * into v_row;

  return v_row;
end;
$function$;
grant execute on function public.request_seller_payout(uuid) to public, anon, authenticated;
grant execute on function public.record_seller_payout(uuid, integer) to public, anon, authenticated;

commit;
