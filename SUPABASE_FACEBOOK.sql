-- Conexão do Facebook (Página da empresa) e pedidos de exclusão de dados da Meta.
-- Seguro para executar de novo. Também aplicado no projeto pela migração "facebook_connection".
-- Regra das conexões: cada empresa (workspace) liga UMA Página, usada por todas as ferramentas dela,
-- e uma mesma Página só pode estar ligada a uma empresa.

-- Dados públicos da Página ligada a cada empresa (sem token).
create table if not exists public.facebook_pages (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  page_id text not null,
  name text not null,
  category text,
  picture_url text,
  link text,
  followers_count integer,
  fb_user_id text,
  permissions text[] not null default '{}',
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists facebook_pages_page_id_key on public.facebook_pages (page_id);

-- Tokens: só as Edge Functions (chave secreta) leem.
create table if not exists public.facebook_tokens (
  workspace_id uuid primary key references public.facebook_pages(workspace_id) on delete cascade,
  page_access_token text not null,
  user_access_token text,
  user_token_expires_at timestamptz,
  refreshed_at timestamptz not null default now()
);

-- Estados do OAuth (protege contra CSRF; expiram em 15 minutos).
create table if not exists public.facebook_oauth_states (
  state text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  return_url text not null,
  created_at timestamptz not null default now()
);

-- Escolha da Página: depois do login, a pessoa escolhe qual das Páginas que administra liga à empresa (expira em 30 min).
create table if not exists public.facebook_page_choices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  fb_user_id text,
  user_access_token text not null,
  user_token_expires_at timestamptz,
  permissions text[] not null default '{}',
  pages jsonb not null,
  created_at timestamptz not null default now()
);

-- Pedidos de exclusão de dados enviados pela Meta (Instagram ou Facebook).
create table if not exists public.meta_data_deletions (
  confirmation_code text primary key,
  platform text not null,
  external_user_id text not null,
  removed_workspaces integer not null default 0,
  requested_at timestamptz not null default now()
);

alter table public.facebook_pages enable row level security;
alter table public.facebook_tokens enable row level security;
alter table public.facebook_oauth_states enable row level security;
alter table public.facebook_page_choices enable row level security;
alter table public.meta_data_deletions enable row level security;

revoke all on public.facebook_tokens from anon, authenticated;
revoke all on public.facebook_oauth_states from anon, authenticated;
revoke all on public.facebook_page_choices from anon, authenticated;
revoke all on public.meta_data_deletions from anon, authenticated;
revoke all on public.facebook_pages from anon;
revoke insert, update, delete on public.facebook_pages from authenticated;
grant select on public.facebook_pages to authenticated;

drop policy if exists "Membros veem a Página do Facebook da empresa" on public.facebook_pages;
create policy "Membros veem a Página do Facebook da empresa" on public.facebook_pages
  for select to authenticated
  using (
    exists (
      select 1 from public.workspace_members
      where workspace_members.workspace_id = facebook_pages.workspace_id
        and workspace_members.user_id = (select auth.uid())
    )
    or exists (
      select 1 from public.panel_admins
      where panel_admins.user_id = (select auth.uid())
    )
  );

-- Para localizar as conexões de uma pessoa num pedido de exclusão da Meta.
create index if not exists facebook_pages_fb_user_id_idx on public.facebook_pages (fb_user_id);
