-- Retour de Wave / Orange Money dans un autre navigateur (Instagram -> Safari) : l'identifiant secret de la tentative de paiement
-- donne la clé de suivi. Seulement une commande SANS compte, payée, depuis moins de 7 jours. (28 déc. 2026)
-- Retour arrière : drop function public.payment_tracking_key(uuid);  (le bouton retombe sur « numéro + téléphone »)
create or replace function public.payment_tracking_key(p_ref uuid) returns text
language plpgsql security definer set search_path to '' as $$
declare v_order uuid;
begin
  select o.id into v_order from public.payment_transactions t join public.orders o on o.id = t.order_id
   where t.id = p_ref and t.status = 'confirmed' and o.payment_status = 'paid' and t.created_at > now() - interval '7 days'
     and ezial_private.is_guest(o.customer_id);
  if v_order is null then return null; end if;
  return ezial_private.ensure_tracking_key(v_order);
end $$;
revoke all on function public.payment_tracking_key(uuid) from public;
grant execute on function public.payment_tracking_key(uuid) to anon, authenticated;
