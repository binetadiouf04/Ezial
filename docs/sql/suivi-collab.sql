-- Vrai suivi des colis offerts (demande de la personne, 31 déc. 2026).
-- Appliquée en production le 31 déc. 2026.
--  * Une commande collab n'est jamais « payée » : elle ne pouvait pas passer à « expédiée » ni entrer dans un envoi groupé.
--  * Page de suivi : étapes datées, délai, incident et adresse de retrait (lien privé seulement) ; aucun code de livraison pour une collab.
--  * Admin > fiche commande : admin_collab_step fait avancer le colis (pas de course de livreur pour une collab).
-- Aucun paiement, versement ni gain n'est créé. Retour : docs/sql/suivi-collab-retour.sql
create table if not exists ezial_private.suivi_collab_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.suivi_collab_sauvegarde from public, anon, authenticated;

do $m$
declare r record; d text; n text;
begin
  for r in select * from (values
    ('public.admin_intl_orders(boolean)', $a$o.payment_status = 'paid'$a$, $b$(o.payment_status = 'paid' or ezial_private.promotion_is_collab(o.promotion_id))$b$, 2),
    ('public.admin_intl_link_yobbal(uuid[],jsonb)', $a$o.payment_status = 'paid'$a$, $b$(o.payment_status = 'paid' or ezial_private.promotion_is_collab(o.promotion_id))$b$, 1),
    ('public.admin_intl_batch_create(uuid[])', $a$o.payment_status <> 'paid'$a$, $b$not (o.payment_status = 'paid' or ezial_private.promotion_is_collab(o.promotion_id))$b$, 1),
    ('ezial_private.intl_set_status(uuid,text,text,boolean,uuid)', $a$if o.payment_status <> 'paid' then$a$, $b$if not (o.payment_status = 'paid' or ezial_private.promotion_is_collab(o.promotion_id)) then$b$, 1),
    ('public.track_order(text,text,text)', $a$     and not exists (select 1 from public.international_shipments s where s.order_id = o.id)$a$, $b$     and not ezial_private.order_is_collab(o.id)
     and not exists (select 1 from public.international_shipments s where s.order_id = o.id)$b$, 1),
    ('public.track_order(text,text,text)', $a$'missionStatus', v_mission,$a$, $b$'missionStatus', coalesce(v_mission, case when ezial_private.order_is_collab(o.id) and o.status in ('out_for_delivery', 'delivered') then o.status end), 'offered', ezial_private.order_is_collab(o.id),$b$, 1),
    ('public.track_order(text,text,text)', $a$jsonb_build_object('status', s.status, 'city', c.name)$a$, $b$jsonb_build_object('status', s.status, 'city', c.name, 'country', (select k.name from public.intl_countries k where k.code = s.country_code),
        'minDays', s.min_days, 'maxDays', s.max_days, 'incident', s.incident,
        'dates', (select jsonb_object_agg(e.status, e.at) from (select x.status, max(x.created_at) as at from public.intl_shipment_events x where x.order_id = o.id and x.status is not null group by x.status) e),
        'arrival', case when v_by_key and s.status in ('available', 'picked_up') and s.arrival_address is not null
                        then jsonb_build_object('address', s.arrival_address, 'phone', s.arrival_phone, 'note', s.arrival_note) end)$b$, 1)) as t(f, a, b, cnt)
  loop
    d := replace(pg_get_functiondef(r.f::regprocedure), E'\r', '');
    if position(r.b in d) > 0 then continue; end if;
    if (length(d) - length(replace(d, r.a, ''))) / length(r.a) <> r.cnt then raise exception '% a changé. Rien n''a été modifié.', r.f; end if;
    insert into ezial_private.suivi_collab_sauvegarde (name, def) values (r.f, d) on conflict (name) do nothing;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

-- p_step null : lecture seule. Réponse null si la commande n'est pas une collab.
create or replace function public.admin_collab_step(p_order_id uuid, p_step text default null)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare o public.orders; s public.international_shipments; v_ready boolean;
begin
  perform ezial_private.assert_admin();
  if not ezial_private.order_is_collab(p_order_id) then
    if p_step is null then return null; end if;
    raise exception 'Cette commande n''est pas un colis offert.' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  select * into s from public.international_shipments where order_id = p_order_id;
  if p_step is not null then
    if o.status = 'cancelled' then raise exception 'Commande annulée.' using errcode = 'P0001'; end if;
    if s.order_id is not null then
      if p_step not in ('handed_over', 'in_transit', 'picked_up') then raise exception 'Étape invalide.' using errcode = 'P0001'; end if;
      update public.order_shops set status = 'ready', updated_at = now() where order_id = o.id and status not in ('ready', 'cancelled');
      perform ezial_private.intl_set_status(o.id, p_step, null, false, (select auth.uid()));
    else
      if p_step not in ('ready', 'out_for_delivery', 'delivered') then raise exception 'Étape invalide.' using errcode = 'P0001'; end if;
      if p_step = 'delivered' then
        update public.order_shops set status = 'delivered', updated_at = now() where order_id = o.id and status not in ('delivered', 'cancelled');
        update public.orders set status = 'delivered', updated_at = now() where id = o.id and status <> 'delivered';
      else
        update public.order_shops set status = 'ready', updated_at = now() where order_id = o.id and status not in ('ready', 'cancelled');
        update public.orders set status = p_step, updated_at = now() where id = o.id and status <> p_step;
      end if;
    end if;
    perform ezial_private.audit('admin', 'collab_step', 'order', o.id, jsonb_build_object('step', p_step));
    select * into o from public.orders where id = p_order_id;
    select * into s from public.international_shipments where order_id = p_order_id;
  end if;
  select bool_and(os.status in ('ready', 'delivered', 'collected', 'picked_up')) into v_ready from public.order_shops os where os.order_id = o.id and os.status <> 'cancelled';
  return jsonb_build_object('international', s.order_id is not null,
    'step', case when o.status = 'cancelled' then 'cancelled' when s.order_id is not null then s.status when o.status in ('out_for_delivery', 'delivered') then o.status when v_ready then 'ready' else 'preparing' end);
end $f$;
revoke all on function public.admin_collab_step(uuid, text) from public, anon;
grant execute on function public.admin_collab_step(uuid, text) to authenticated;
notify pgrst, 'reload schema';
