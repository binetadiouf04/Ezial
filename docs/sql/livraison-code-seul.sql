-- Livraison validée par le code de la cliente, sans photo (demande de la propriétaire, 28 déc. 2026).
-- Les protections du code restent : 5 essais, blocage de 15 minutes, mission attribuée et « en livraison ».
do $mig$
declare d text; n text;
begin
  d := replace(pg_get_functiondef('public.driver_complete_delivery(uuid,text,text)'::regprocedure), chr(13), '');
  if position('code seul' in d) = 0 then
    n := replace(d, $a$  if coalesce(trim(p_proof_photo_path), '') = '' or split_part(p_proof_photo_path, '/', 1) <> v_uid::text then
    raise exception 'Preuve photo manquante.' using errcode = 'P0001';
  end if;$a$, $b$  -- Livraison validée par le code seul (28 déc. 2026). Une photo reste acceptée (ancienne version de l'application), dans son dossier.
  if coalesce(trim(p_proof_photo_path), '') = '' then p_proof_photo_path := null;
  elsif split_part(p_proof_photo_path, '/', 1) <> v_uid::text then
    raise exception 'Photo refusée.' using errcode = 'P0001';
  end if;$b$);
    n := replace(n, 'p_proof_photo_path text)', 'p_proof_photo_path text DEFAULT NULL::text)');
    if n = d or position('DEFAULT NULL::text' in n) = 0 or position('code seul' in n) = 0 then raise exception 'driver_complete_delivery a changé : rien n''a été modifié'; end if;
    execute n;
  end if;
end $mig$;
