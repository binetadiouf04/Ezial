-- Retour arrière : boutiques de nouveau toutes visibles.
drop function if exists public.admin_set_shop_hidden(uuid, boolean);
drop trigger if exists trg_shop_unhide_on_active_product on public.products;
drop function if exists ezial_private.shop_unhide_on_active_product();
drop trigger if exists trg_shop_unhide_when_complete on public.shops;
drop function if exists ezial_private.shop_unhide_when_complete();
drop policy if exists "Anyone can view active shops" on public.shops;
create policy "Anyone can view active shops" on public.shops for select to anon, authenticated using (status = 'active');
-- retire de lock_shop_privileged_columns les deux lignes qui parlent de hidden_at, avant de supprimer la colonne
do $$
declare d text; l text;
begin
  d := pg_get_functiondef('ezial_private.lock_shop_privileged_columns'::regproc);
  foreach l in array array[
    E'    if new.hidden_at is not null then new.hidden_at := null; end if;\n',
    E'    if new.hidden_at is distinct from old.hidden_at and coalesce(current_setting(''ezial.shop_unhide'', true), '''') <> ''1'' then v_blocked := array_append(v_blocked, ''hidden_at''); new.hidden_at := old.hidden_at; end if;\n'] loop
    d := replace(d, l, '');
  end loop;
  if position('hidden_at' in d) > 0 then raise exception 'hidden_at encore présent dans la fonction.'; end if;
  execute d;
end $$;
alter table public.shops drop column if exists hidden_at;
