-- Ninpozan Management System — Migração 0013 (circulares das exposições)
-- O coletor baixa o PDF da circular, guarda o arquivo e o texto de cada página e propõe
-- ofertas de título. Quem revisa é um usuário do sistema. O coletor não credita ponto
-- de ranking e a revisão não cria homologação.
--
-- Rodar no SQL Editor do Supabase, depois da 0012.

alter table public.crawl_events
  add column if not exists has_circular boolean not null default false;

-- ---------------------------------------------------------------------------
-- crawl_documents — uma versão do PDF de um evento. O mesmo hash não duplica.
-- ---------------------------------------------------------------------------
create table if not exists public.crawl_documents (
  id                 uuid primary key default gen_random_uuid(),
  event_id           uuid not null references public.crawl_events (id) on delete cascade,
  url                text not null,
  page_url           text not null,
  content_hash       text not null,
  byte_size          integer not null,
  storage_path       text,
  version            integer not null,
  is_current         boolean not null default true,
  batch_id           uuid,
  extraction_method  text not null check (extraction_method in ('native', 'ocr', 'mixed', 'none')),
  status             text not null check (status in ('extracted', 'incomplete', 'failed')),
  error              text,
  quality            text not null default '',
  page_count         integer not null default 0,
  unusable_pages     integer not null default 0,
  collected_at       timestamptz not null default now(),
  unique (event_id, content_hash)
);

create index if not exists idx_crawl_documents_event on public.crawl_documents (event_id);

-- ---------------------------------------------------------------------------
-- crawl_document_pages — o texto de cada página, para conferir a regra na origem
-- ---------------------------------------------------------------------------
create table if not exists public.crawl_document_pages (
  document_id  uuid not null references public.crawl_documents (id) on delete cascade,
  page_number  integer not null,
  text_content text not null,
  method       text not null check (method in ('native', 'ocr', 'none')),
  usable       boolean not null,
  confidence   numeric,
  primary key (document_id, page_number)
);

-- ---------------------------------------------------------------------------
-- crawl_title_offerings — o que a leitura propôs. Pendente até um humano revisar.
-- ---------------------------------------------------------------------------
create table if not exists public.crawl_title_offerings (
  id                uuid primary key default gen_random_uuid(),
  document_id       uuid not null references public.crawl_documents (id) on delete cascade,
  event_id          uuid not null references public.crawl_events (id) on delete cascade,
  offering_key      text not null,
  role              text not null check (role in ('offer', 'mention', 'ambiguous')),
  title_as_written  text not null,
  catalog_title_id  text,
  page_number       integer not null,
  excerpt           text not null,
  fields            jsonb not null,
  blockers          text[] not null default '{}',
  extractor_version text not null,
  review_status     text not null default 'pending_review'
                      check (review_status in ('pending_review', 'approved', 'rejected')),
  reviewed_by       uuid,
  reviewed_at       timestamptz,
  unique (document_id, offering_key)
);

create index if not exists idx_crawl_offerings_event on public.crawl_title_offerings (event_id);

-- ---------------------------------------------------------------------------
-- crawl_offering_reviews — quem aprovou ou rejeitou, e quando
-- ---------------------------------------------------------------------------
create table if not exists public.crawl_offering_reviews (
  id          uuid primary key default gen_random_uuid(),
  offering_id uuid not null references public.crawl_title_offerings (id) on delete cascade,
  action      text not null check (action in ('approved', 'rejected')),
  note        text,
  reviewer_id uuid not null,
  created_at  timestamptz not null default now()
);

alter table public.crawl_documents enable row level security;
alter table public.crawl_document_pages enable row level security;
alter table public.crawl_title_offerings enable row level security;
alter table public.crawl_offering_reviews enable row level security;

drop policy if exists "crawl_documents_select_authenticated" on public.crawl_documents;
create policy "crawl_documents_select_authenticated" on public.crawl_documents
  for select to authenticated using (true);

drop policy if exists "crawl_document_pages_select_authenticated" on public.crawl_document_pages;
create policy "crawl_document_pages_select_authenticated" on public.crawl_document_pages
  for select to authenticated using (true);

drop policy if exists "crawl_title_offerings_select_authenticated" on public.crawl_title_offerings;
create policy "crawl_title_offerings_select_authenticated" on public.crawl_title_offerings
  for select to authenticated using (true);

drop policy if exists "crawl_offering_reviews_select_authenticated" on public.crawl_offering_reviews;
create policy "crawl_offering_reviews_select_authenticated" on public.crawl_offering_reviews
  for select to authenticated using (true);

-- A revisão passa por uma função: o usuário não edita o texto extraído nem a página.
create or replace function public.review_crawl_offering(
  p_offering uuid,
  p_action text,
  p_note text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sessão inválida.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.memberships where profile_id = auth.uid()) then
    raise exception 'Sem organização.' using errcode = 'insufficient_privilege';
  end if;
  if p_action not in ('approved', 'rejected') then
    raise exception 'Ação inválida.';
  end if;

  update public.crawl_title_offerings
    set review_status = p_action,
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_offering;
  if not found then
    raise exception 'Oferta não encontrada.';
  end if;

  insert into public.crawl_offering_reviews (offering_id, action, note, reviewer_id)
  values (p_offering, p_action, nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
end;
$$;

revoke all on function public.review_crawl_offering(uuid, text, text) from public;
grant execute on function public.review_crawl_offering(uuid, text, text) to authenticated;

-- Arquivo do PDF. Leitura para quem está logado; quem envia é o coletor (service_role).
insert into storage.buckets (id, name, public)
values ('crawl-documents', 'crawl-documents', false)
on conflict (id) do nothing;

drop policy if exists "crawl_documents_storage_read" on storage.objects;
create policy "crawl_documents_storage_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'crawl-documents');
