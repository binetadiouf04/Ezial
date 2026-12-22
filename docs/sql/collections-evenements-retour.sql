drop function if exists public.public_active_collections();
drop function if exists public.admin_collections();
drop function if exists public.admin_save_collection(uuid, text, text, text, uuid[]);
drop function if exists public.admin_set_collection_active(uuid, boolean);
drop function if exists public.admin_delete_collection(uuid);
drop table if exists public.home_collection_products;
drop table if exists public.home_collections;
