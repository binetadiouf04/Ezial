-- Mission réservée à un livreur (17 déc. 2026) : les courses de démonstration du tutoriel ne doivent être visibles et
-- acceptables que par le livreur du tutoriel (Isidore), pas par les vrais livreurs.
-- delivery_missions.only_driver_id : si renseigné, seule cette personne voit la mission disponible et peut l'accepter ;
-- NULL (toutes les missions existantes et futures) = comportement inchangé. L'administration voit tout.
-- Idempotent (repère « only_driver »). Retour : mission-livreur-reservee-retour.sql.
begin;
alter table public.delivery_missions add column if not exists only_driver_id uuid references public.profiles(id) on delete set null;

create or replace function pg_temp.od_patch(p_sig text, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text; n integer;
begin
  v_def := replace(pg_get_functiondef(p_sig::regprocedure), E'\r', '');
  if position('only_driver' in v_def) > 0 then return; end if;
  n := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
  if n <> 1 then raise exception '% a changé : repère introuvable (% occurrence(s)). Rien n''a été modifié.', p_sig, n; end if;
  execute replace(v_def, p_old, p_new);
end $f$;

select pg_temp.od_patch('public.driver_available_missions()',
  'where dm.status = ''available'' and dm.driver_id is null and public.driver_zone_allows(',
  'where dm.status = ''available'' and dm.driver_id is null and (dm.only_driver_id is null or dm.only_driver_id = auth.uid() /* only_driver */) and public.driver_zone_allows(');
select pg_temp.od_patch('public.accept_delivery_mission(uuid)',
  'where id = p_mission_id and driver_id is null and status = ''available''',
  'where id = p_mission_id and driver_id is null and status = ''available'' and (only_driver_id is null or only_driver_id = auth.uid() /* only_driver */)');

do $pol$
declare v_q text; v_new text;
begin
  select pg_get_expr(polqual, polrelid) into v_q from pg_policy where polrelid = 'public.delivery_missions'::regclass and polname = 'Drivers can view available or own missions';
  if v_q is null then raise exception 'Politique « Drivers can view available or own missions » introuvable. Rien n''a été modifié.'; end if;
  if position('only_driver_id' in v_q) = 0 then
    v_new := replace(v_q, '(status = ''available''::text) AND', '(status = ''available''::text) AND ((only_driver_id IS NULL) OR (only_driver_id = ( SELECT auth.uid() AS uid))) AND');
    if v_new = v_q then raise exception 'Politique des missions : repère introuvable. Rien n''a été modifié.'; end if;
    execute format('alter policy %I on public.delivery_missions using (%s)', 'Drivers can view available or own missions', v_new);
  end if;
  select pg_get_expr(polqual, polrelid) into v_q from pg_policy where polrelid = 'public.delivery_stops'::regclass and polname = 'drivers_select_available_mission_stops';
  if v_q is null then raise exception 'Politique « drivers_select_available_mission_stops » introuvable. Rien n''a été modifié.'; end if;
  if position('only_driver_id' in v_q) = 0 then
    v_new := replace(v_q, '(dm.status = ''available''::text) AND', '(dm.status = ''available''::text) AND ((dm.only_driver_id IS NULL) OR (dm.only_driver_id = ( SELECT auth.uid() AS uid))) AND');
    if v_new = v_q then raise exception 'Politique des arrêts : repère introuvable. Rien n''a été modifié.'; end if;
    execute format('alter policy %I on public.delivery_stops using (%s)', 'drivers_select_available_mission_stops', v_new);
  end if;
end $pol$;
commit;
