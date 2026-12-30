-- ============================================================================
-- Remboursement automatique dès qu'une commande PAYÉE est annulée (demande de la personne, 30 déc. 2026).
--   * Seules les annulations partent seules ; une réclamation approuvée attend toujours un clic (« Rembourser »).
--   * L'envoi attend 5 minutes après l'annulation : une annulation par erreur peut encore être rétablie (cas réel : commande 085).
--   * Plafond refund_settings.max_auto_fcfa (25 000 FCFA) ; au-dessus : un clic.
--   * Même moyen que le paiement (Wave ou Orange Money), au numéro de la commande. Carte bancaire : inchangé (Bictorys).
--   * Les messages ne demandent plus de rembourser à la main quand l'envoi est automatique (sinon double remboursement).
-- Rien de rétroactif : aucun remboursement en attente à l'exécution (sinon la migration s'arrête).
-- La fonction Edge refunds-dispatch doit être déployée avant. Retour arrière : remboursements-automatiques-retour.sql.
-- ============================================================================
do $mig$
declare v_def text; r record;
begin
  if exists (select 1 from public.customer_refunds where status in ('authorized', 'processing', 'uncertain')) then
    raise exception 'Un remboursement est en cours : rien n''a été modifié.';
  end if;
  for r in select * from (values
    ('ezial_private.create_customer_refund(text,uuid,integer)',
     'if v_provider <> ''manual'' and ezial_private.refund_auto_ok(',
     'if p_source = ''shop_cancellation'' and v_provider <> ''manual'' and ezial_private.refund_auto_ok('),
    ('public.customer_refund_claim(text[],integer)',
     'and r.attempts < 3 and r.recipient_phone is not null',
     'and r.attempts < 3 and r.recipient_phone is not null and (r.authorized_by is not null or r.authorized_at <= now() - interval ''5 minutes'')'),
    ('public.admin_cancel_order_shop(uuid,text,text)', '''Vous serez remboursé de '' || v_part || '' FCFA : Ezial vous contactera. ''', 'ezial_private.refund_customer_text(c.id, v_part)'),
    ('public.seller_cancel_order_shop(uuid,text,text)', '''Vous serez remboursé de '' || v_part || '' FCFA : Ezial vous contactera. ''', 'ezial_private.refund_customer_text(c.id, v_part)'),
    ('public.admin_cancel_order_shop(uuid,text,text)', '''Remboursement à effectuer : '' || v_part', 'ezial_private.refund_admin_label(c.id) || v_part'),
    ('public.seller_cancel_order_shop(uuid,text,text)', '''Remboursement à effectuer : '' || v_part', 'ezial_private.refund_admin_label(c.id) || v_part')
  ) as x(sig, old, new) loop
    v_def := replace(pg_get_functiondef(r.sig::regprocedure), E'\r', '');
    if position(r.new in v_def) > 0 then continue; end if;
    if length(v_def) - length(replace(v_def, r.old, '')) <> length(r.old) then
      raise exception '% a changé : repère introuvable. Rien n''a été modifié.', r.sig;
    end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $mig$;

create or replace function ezial_private.refund_is_auto(p_cancellation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.customer_refunds r where r.source = 'shop_cancellation' and r.source_id = p_cancellation and r.status = 'authorized');
$$;
create or replace function ezial_private.refund_customer_text(p_cancellation uuid, p_amount integer) returns text
language sql stable security definer set search_path = '' as $$
  select 'Vous serez remboursé de ' || p_amount || ' FCFA'
      || case when ezial_private.refund_is_auto(p_cancellation) then ' dans quelques minutes, au numéro de la commande. ' else ', au numéro de la commande. ' end;
$$;
create or replace function ezial_private.refund_admin_label(p_cancellation uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when ezial_private.refund_is_auto(p_cancellation) then 'Remboursement automatique, rien à faire : ' else 'Remboursement à effectuer : ' end;
$$;
revoke all on function ezial_private.refund_is_auto(uuid), ezial_private.refund_customer_text(uuid, integer), ezial_private.refund_admin_label(uuid) from public, anon, authenticated;
