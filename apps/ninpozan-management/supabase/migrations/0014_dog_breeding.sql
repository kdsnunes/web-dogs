-- Ninpozan Management System — Migração 0014 (cão da criação)
-- O ranking de criador só soma títulos de cães marcados como da criação.
-- Quem já está cadastrado começa marcado quando o nome de registro abre com o afixo Ninpozan.
--
-- Rodar no SQL Editor do Supabase, depois da 0013.

alter table public.dogs
  add column if not exists bred_by_kennel boolean not null default false;

update public.dogs
   set bred_by_kennel = true
 where bred_by_kennel = false
   and (
     upper(trim(registered_name)) = 'NINPOZAN'
     or upper(trim(registered_name)) like 'NINPOZAN %'
   );
