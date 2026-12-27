-- Ezial — téléphone relié de nouveau à un compte : une seule alerte de rappel pour les commandes en cours
-- arrivées pendant qu'il était déconnecté (7 derniers jours, alertes non lues). Boutique, équipe et administration.
-- Appelée par register_push_subscription, seulement quand l'appareil n'était pas déjà relié à CE compte.
-- Ne modifie aucune commande ni aucune alerte. Retour : docs/sql/push-rappel-commandes-retour.sql
create or replace function public.push_missed_orders(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_admin boolean := exists (select 1 from public.admins a where a.user_id = p_user_id);
  v_n int;
begin
  if v_admin then
    select count(distinct n.order_id) into v_n
      from public.admin_notifications n join public.orders o on o.id = n.order_id
     where n.type = 'new_order' and not n.is_read and n.created_at > now() - interval '7 days'
       and o.status not in ('delivered', 'cancelled');
  else
    select count(distinct n.order_id) into v_n
      from public.notifications n join public.orders o on o.id = n.order_id
     where n.user_id = p_user_id and n.type = 'seller_new_order' and not n.is_read
       and n.created_at > now() - interval '7 days'
       and o.status not in ('delivered', 'cancelled');
  end if;
  if v_n > 0 then
    perform public.push_notify(p_user_id,
      case when v_n = 1 then '1 commande en cours à voir' else v_n || ' commandes en cours à voir' end,
      'Arrivée' || case when v_n > 1 then 's' else '' end || ' pendant que ce téléphone était déconnecté.',
      case when v_admin then '/pro/admin/commandes' else '/pro/seller/commandes' end);
  end if;
exception when others then
  null; -- un rappel manqué ne bloque jamais l'enregistrement de l'appareil
end;
$$;
revoke all on function public.push_missed_orders(uuid) from public, anon, authenticated;

create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  v_uid uuid := (select auth.uid());
  v_known boolean;
begin
  if v_uid is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh), 0) not between 20 and 200
     or coalesce(length(p_auth), 0) not between 10 and 100 then
    raise exception 'Abonnement invalide.' using errcode = 'P0001';
  end if;
  v_known := exists (select 1 from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id = v_uid);
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, last_seen_at)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), now())
  on conflict (endpoint) do update
     set user_id = excluded.user_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         user_agent = excluded.user_agent,
         last_seen_at = now();
  if not v_known then perform public.push_missed_orders(v_uid); end if;
  begin
    if not exists (select 1 from public.welcome_promo_push w where w.user_id = v_uid)
       and not exists (select 1 from public.orders o where o.customer_id = v_uid and o.status <> 'cancelled')
       and not exists (select 1 from public.shops s where s.owner_id = v_uid)
       and exists (select 1 from public.promotions p
                    where p.code = 'EZIAL2500' and p.status = 'active' and p.audience = 'new_customers'
                      and now() >= p.starts_at and now() < p.ends_at)
    then
      insert into public.welcome_promo_push (user_id) values (v_uid) on conflict do nothing;
      if found then
        perform public.push_notify(v_uid, 'Bienvenue sur Ezial',
          'Nouveau client ? Profitez du code EZIAL2500 : 2 500 FCFA offerts sur votre première commande dès 25 000 FCFA d’achats.',
          '/');
      end if;
    end if;
  exception when others then
    null;
  end;
end;
$function$;
