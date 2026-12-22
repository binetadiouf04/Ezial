-- Code EZIAL2500 (2 500 FCFA, nouveaux clients, première commande, une fois par client)
-- + notification de bienvenue envoyée une seule fois quand un nouveau client active les notifications.

-- 1. Le code ne doit pas être limité à une seule utilisation au total (max_uses_total = 1 le bloquait après le 1er client).
update public.promotions set max_uses_total = null where code = 'EZIAL2500';

-- 2. Mémoire « message déjà envoyé » (une seule fois par compte). RLS fermée : aucune policy.
create table if not exists public.welcome_promo_push (
  user_id uuid primary key references auth.users(id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table public.welcome_promo_push enable row level security;
revoke all on public.welcome_promo_push from anon, authenticated;

-- 3. Enregistrement de l'appareil : même fonction qu'avant + message de bienvenue (jamais bloquant).
create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh), 0) not between 20 and 200
     or coalesce(length(p_auth), 0) not between 10 and 100 then
    raise exception 'Abonnement invalide.' using errcode = 'P0001';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, last_seen_at)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), now())
  on conflict (endpoint) do update
     set user_id = excluded.user_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         user_agent = excluded.user_agent,
         last_seen_at = now();

  -- Bienvenue : seulement un client sans aucune commande (hors annulée), pas un vendeur, une seule fois,
  -- et seulement tant que le code EZIAL2500 est actif.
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
    null; -- le message de bienvenue ne doit jamais empêcher l'activation des notifications
  end;
end;
$function$;
