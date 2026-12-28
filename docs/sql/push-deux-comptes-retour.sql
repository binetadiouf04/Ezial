-- Retour arrière de docs/sql/push-deux-comptes.sql : un appareil = un seul compte (le plus récent est gardé).
delete from public.push_subscriptions a using public.push_subscriptions b
 where a.endpoint = b.endpoint and a.id <> b.id and (a.last_seen_at, a.id) < (b.last_seen_at, b.id);
alter table public.push_subscriptions drop constraint if exists push_subscriptions_endpoint_user_key;
alter table public.push_subscriptions add constraint push_subscriptions_endpoint_key unique (endpoint);
drop function if exists public.register_push_subscription(text, text, text, text, uuid);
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
revoke all on function public.register_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.register_push_subscription(text, text, text, text) to authenticated;
