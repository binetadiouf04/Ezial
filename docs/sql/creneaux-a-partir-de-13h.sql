-- Livraison urgente (demandes de la personne, 30 déc. 2026) : plus de créneau le matin, première heure à 13h ;
-- commande au moins 4 HEURES avant le créneau (avant : 1 heure). Les commandes déjà passées ne changent pas.
-- Livraison normale : à partir du lendemain, première heure à 13h, donc toujours au moins 13 heures avant (règle : 8 heures).
update public.urgent_delivery_settings set updated_at = now(), min_lead_minutes = 240, slots = '[
  {"label":"13h–15h","start":"13:00","end":"15:00","cutoff":"09:00","enabled":true},
  {"label":"15h–18h","start":"15:00","end":"18:00","cutoff":"11:00","enabled":true},
  {"label":"18h–20h","start":"18:00","end":"20:00","cutoff":"14:00","enabled":true}
]'::jsonb where id;
