-- Tour du site après les premières commandes (26 déc. 2026). Quatre oublis corrigés :
-- 1. Course partie / livrée : la commande et les parts des boutiques suivent (elles restaient « confirmée » / « prête »). Conséquences
--    réparées d'un coup : e-mail « Commande livrée » jamais envoyé, commande livrée affichée « en cours » ou « en retard » dans l'Admin,
--    commande jamais rangée dans « Terminées » chez le vendeur.
-- 2. Commande jamais payée : le client ne reçoit plus « Une partie de votre commande a été annulée » en plus du vrai message.
-- 3. Demandes fournisseurs : une commande jamais payée n'apparaît plus « à envoyer ».
-- 4. Paiement qui ne démarre pas (panne du 25 déc.) : Ezial est prévenu au bout de 3 minutes.
-- 5. Fournisseurs payés par Wave : le versement passait « autorisé automatiquement » sans jamais partir (aucun envoi Wave n'est branché) ni
--    prévenir personne. L'interrupteur Wave est éteint : le versement attend désormais « à payer », avec une alerte.
-- Aucun argent déplacé. Idempotent. Retour : suivi-apres-livraison-retour.sql.

-- 1. -------------------------------------------------------------------------------------------------------------------------
create or replace function ezial_private.complete_order_if_done(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.international_shipments s where s.order_id = p_order) then return; end if; -- Retrait GP : suivi à part
  update public.orders o set updated_at = now(),
         status = case when exists (select 1 from public.order_shops s where s.order_id = o.id and s.fulfillment_type = 'delivery' and s.status <> 'cancelled') then 'delivered' else 'picked_up' end
   where o.id = p_order and o.status not in ('cancelled', 'delivered', 'picked_up')
     and exists (select 1 from public.order_shops s where s.order_id = o.id and s.status <> 'cancelled')
     and not exists (select 1 from public.order_shops s where s.order_id = o.id and s.status not in ('cancelled', 'delivered', 'picked_up', 'collected'));
end $$;
revoke all on function ezial_private.complete_order_if_done(uuid) from public, anon, authenticated;

create or replace function ezial_private.trg_sync_order_progress() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if tg_table_name = 'delivery_missions' then
      if new.status = 'out_for_delivery' then
        update public.orders set status = 'out_for_delivery', updated_at = now() where id = new.order_id and status in ('confirmed', 'preparing', 'ready');
      elsif new.status = 'delivered' then
        update public.order_shops set status = 'delivered', updated_at = now() where order_id = new.order_id and fulfillment_type = 'delivery' and status = 'ready';
        perform ezial_private.complete_order_if_done(new.order_id);
      end if;
    else
      perform ezial_private.complete_order_if_done(new.order_id);
    end if;
  exception when others then
    -- Jamais bloquant pour le livreur ou la boutique.
    raise warning 'suivi de commande (%) : %', new.order_id, sqlerrm;
  end;
  return null;
end $$;
revoke all on function ezial_private.trg_sync_order_progress() from public, anon, authenticated;
drop trigger if exists z_sync_order_progress on public.delivery_missions;
create trigger z_sync_order_progress after update of status on public.delivery_missions for each row
  when (new.status is distinct from old.status and new.status in ('out_for_delivery', 'delivered')) execute function ezial_private.trg_sync_order_progress();
drop trigger if exists z_sync_order_progress on public.order_shops;
create trigger z_sync_order_progress after update of status on public.order_shops for each row
  when (new.status is distinct from old.status and new.fulfillment_type = 'pickup' and new.status in ('picked_up', 'collected')) execute function ezial_private.trg_sync_order_progress();

-- 2. et 3. --------------------------------------------------------------------------------------------------------------------
do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public.notify_customer_order_shop_status()'::regprocedure);
  if position('order_is_unpaid' in d) = 0 then
    n := replace(d, 'elsif new.status = ''cancelled'' and', 'elsif new.status = ''cancelled'' and not public.order_is_unpaid(new.order_id) and');
    if n = d then raise exception 'marqueur introuvable (annulation client)'; end if;
    execute n;
  end if;
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'admin_supplier_requests';
  if position('order_is_unpaid' in d) = 0 then
    n := replace(d, 'where p_status is null or r.status = p_status order by', 'where (p_status is null or r.status = p_status) and not public.order_is_unpaid(r.order_id) order by');
    if n = d then raise exception 'marqueur introuvable (demandes fournisseurs)'; end if;
    execute n;
  end if;
end $mig$;

-- 4. --------------------------------------------------------------------------------------------------------------------------
create or replace function ezial_private.payment_start_watch() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v integer := 0;
begin
  for r in select o.id, o.order_number, o.total_amount, o.payment_method from public.orders o
            where o.payment_required and o.paid_processed_at is null and o.payment_status = 'pending' and o.status <> 'cancelled'
              and o.created_at between now() - interval '60 minutes' and now() - interval '3 minutes'
              and not exists (select 1 from public.payment_transactions t where t.order_id = o.id)
              and not exists (select 1 from public.reminders_sent s where s.reminder_type = 'payment_not_started' and s.target_id = o.id) loop
    insert into public.reminders_sent (reminder_type, target_id) values ('payment_not_started', r.id);
    perform public.notify_admins('payment_not_started', 'Paiement ' || case r.payment_method when 'wave' then 'Wave' when 'orange_money' then 'Orange Money' when 'card' then 'par carte' else '' end
      || ' non démarré : commande ' || r.order_number || ', ' || r.total_amount || ' FCFA. Le client est peut-être bloqué, contactez-le.', '/pro/admin/commandes/' || r.id, r.id, null, null, null);
    v := v + 1;
  end loop;
  return v;
end $$;
revoke all on function ezial_private.payment_start_watch() from public, anon, authenticated;
do $c$ begin -- même nom : pg_cron met la tâche à jour, sans doublon
  if to_regnamespace('cron') is not null then
    perform cron.schedule('payment-start-watch', '* * * * *', 'select ezial_private.payment_start_watch();');
  end if;
end $c$;

-- 5. --------------------------------------------------------------------------------------------------------------------------
update public.supplier_automation_settings set wave_payouts_enabled = false, updated_at = now() where id and wave_payouts_enabled;

-- Commandes déjà livrées avant ce correctif : remises au bon statut, sans leur envoyer d'e-mail en retard ---------------------------------
do $b$
declare r record;
begin
  for r in select distinct m.order_id from public.delivery_missions m join public.orders o on o.id = m.order_id
            where m.status = 'delivered' and o.status not in ('cancelled', 'delivered', 'picked_up') loop
    update public.order_shops set status = 'delivered' where order_id = r.order_id and fulfillment_type = 'delivery' and status = 'ready';
    perform ezial_private.complete_order_if_done(r.order_id);
    delete from public.email_outbox where order_id = r.order_id and kind = 'order_delivered' and status = 'pending' and created_at > now() - interval '1 minute';
  end loop;
end $b$;
