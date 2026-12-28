-- Photos sécurisées (preuves de livraison, réclamations) : lecture rapide. (28 déc. 2026)
-- L'ancienne règle imbriquait les RLS de order_claims, orders, order_shops, shops, delivery_missions, profiles et admins : chaque lien
-- de photo demandé par l'application livreur occupait la base 15 à 60 secondes et figeait TOUT le site (00h04, 00h16, 00h36, 00h59,
-- 01h28, 02h03, 02h15, 02h28 le 28 déc.). Mêmes droits, vérifiés par une seule fonction (44 ms au premier appel, 4 ms ensuite).
-- Voient une photo : la personne qui l'a envoyée, l'admin, la cliente et la boutique de la commande, l'équipe « réclamations ».
create or replace function public.rls_can_read_secure_photo(p_name text) returns boolean
language sql stable security definer set search_path to '' as $$
  select (select auth.uid()) is not null and (
    (storage.foldername(p_name))[1] = (select auth.uid())::text
    or exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
    or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'::public.user_role)
    or exists (select 1 from public.order_claims c left join public.shops s on s.id = c.shop_id left join public.orders o on o.id = c.order_id
                where p_name = any (c.photo_paths) and (s.owner_id = (select auth.uid()) or o.customer_id = (select auth.uid())
                  or c.shop_id = any ((select public.team_shop_ids('reclamations'::text))::uuid[])))
    or exists (select 1 from public.delivery_missions dm join public.orders o on o.id = dm.order_id
                where dm.proof_photo_path = p_name and (o.customer_id = (select auth.uid())
                  or exists (select 1 from public.order_shops os join public.shops s on s.id = os.shop_id where os.order_id = o.id and s.owner_id = (select auth.uid()))))
  );
$$;
revoke all on function public.rls_can_read_secure_photo(text) from public;
grant execute on function public.rls_can_read_secure_photo(text) to anon, authenticated, service_role;
drop policy if exists secure_photos_select on storage.objects;
drop policy if exists team_claim_photos_select on storage.objects;
create policy secure_photos_select on storage.objects for select to public using (bucket_id = 'secure-photos' and public.rls_can_read_secure_photo(name));
