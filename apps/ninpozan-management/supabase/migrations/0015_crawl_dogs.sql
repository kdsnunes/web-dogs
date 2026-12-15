-- Ninpozan Management System — Migração 0015 (cadastro da raça visto nas pistas)
-- Cães de outros canis que aparecem nos resultados. Não entram na tabela `dogs`:
-- aquela continua sendo só o plantel do canil. O serviço de gestão reconhece os
-- nossos pelo número de registro (ou pelo nome registrado) já cadastrado.

create table if not exists public.crawl_dogs (
  registration_number text primary key,
  name                 text,
  breed                text not null default 'SHIBA',
  sex                  text,
  birth_date           date,
  microchip            text,
  sire                 text,
  dam                  text,
  breeder              text,
  owner_name           text,
  handler_name         text,
  record_available     boolean not null default false,
  source_file          text,
  first_seen_event     text,
  events_seen          text[] not null default '{}',
  updated_at           timestamptz not null default now()
);

create index if not exists idx_crawl_dogs_name on public.crawl_dogs (name);

-- ---------------------------------------------------------------------------
-- crawl_imports — última carga de cada arquivo JSON do arquivo local
-- ---------------------------------------------------------------------------
create table if not exists public.crawl_imports (
  path         text primary key,
  content_hash text not null,
  entry_count  integer not null default 0,
  imported_at  timestamptz not null default now()
);

alter table public.crawl_dogs enable row level security;
alter table public.crawl_imports enable row level security;

drop policy if exists "crawl_dogs_select_authenticated" on public.crawl_dogs;
create policy "crawl_dogs_select_authenticated" on public.crawl_dogs
  for select to authenticated using (true);

-- crawl_imports só é escrita pelo importador, com a chave service_role.
