-- Retour arrière de docs/sql/suivi-collab.sql : versions sauvegardées des fonctions (track_order comprise).
do $m$ declare r record; begin for r in select def from ezial_private.suivi_collab_sauvegarde loop execute r.def; end loop; end $m$;
drop function if exists public.admin_collab_step(uuid, text);
notify pgrst, 'reload schema';
