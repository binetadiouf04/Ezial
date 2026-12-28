-- Ezial — un même téléphone peut recevoir les alertes de DEUX comptes ouverts en même temps (boutique et cliente).
-- Suite de docs/sql/push-rappel-commandes.sql. Aucune donnée supprimée. Compatible avec la version en ligne du site
-- (appel sans p_keep_user : comportement d'avant). Retour : docs/sql/push-deux-comptes-retour.sql
alter table public.push_subscriptions drop constraint if exists push_subscriptions_endpoint_key;
alter table public.push_subscriptions add constraint push_subscriptions_endpoint_user_key unique (endpoint, user_id);
drop function if exists public.register_push_subscription(text, text, text, text);
create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null, p_keep_user uuid default null)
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
  -- Comptes qui ne sont plus connectés sur cet appareil : retirés. L'autre compte encore ouvert (boutique / cliente)
  -- garde ses alertes. p_keep_user ne peut que CONSERVER une ligne existante, jamais en créer une.
  delete from public.push_subscriptions s
   where s.endpoint = p_endpoint and s.user_id <> v_uid and s.user_id is distinct from p_keep_user;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, last_seen_at)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), now())
  on conflict (endpoint, user_id) do update
     set p256dh = excluded.p256dh,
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
revoke all on function public.register_push_subscription(text, text, text, text, uuid) from public, anon;
grant execute on function public.register_push_subscription(text, text, text, text, uuid) to authenticated;
