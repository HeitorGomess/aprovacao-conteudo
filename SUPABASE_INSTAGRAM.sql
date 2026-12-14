-- Queue Repost: conexão real com o Instagram (API do Instagram com login do Instagram).
-- Seguro para executar de novo. Também aplicado no projeto pela migração "instagram_connection".

-- Dados públicos da conta conectada a cada empresa (sem token).
create table if not exists public.instagram_accounts (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  ig_user_id text not null,
  username text not null,
  name text,
  account_type text,
  profile_picture_url text,
  followers_count integer,
  media_count integer,
  permissions text[] not null default '{}',
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default now(),
  token_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Token de acesso: só as Edge Functions (chave secreta) leem. Sem políticas = nenhum acesso pelo navegador.
create table if not exists public.instagram_tokens (
  workspace_id uuid primary key references public.instagram_accounts(workspace_id) on delete cascade,
  access_token text not null,
  refreshed_at timestamptz not null default now()
);

-- Estados do OAuth (protege contra CSRF; expiram em 15 minutos).
create table if not exists public.instagram_oauth_states (
  state text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  return_url text not null,
  created_at timestamptz not null default now()
);

alter table public.instagram_accounts enable row level security;
alter table public.instagram_tokens enable row level security;
alter table public.instagram_oauth_states enable row level security;

revoke all on public.instagram_tokens from anon, authenticated;
revoke all on public.instagram_oauth_states from anon, authenticated;
revoke all on public.instagram_accounts from anon;
revoke insert, update, delete on public.instagram_accounts from authenticated;
grant select on public.instagram_accounts to authenticated;

drop policy if exists instagram_accounts_read_members on public.instagram_accounts;
create policy instagram_accounts_read_members
  on public.instagram_accounts
  for select
  to authenticated
  using (
    exists (
      select 1 from public.workspace_members
      where workspace_members.workspace_id = instagram_accounts.workspace_id
        and workspace_members.user_id = (select auth.uid())
    )
    or exists (
      select 1 from public.panel_admins
      where panel_admins.user_id = (select auth.uid())
    )
  );

-- Cache dos dados lidos do Instagram (evita estourar o limite de chamadas da Meta). Só as Edge Functions acessam.
create table if not exists public.instagram_cache (
  workspace_id uuid primary key references public.instagram_accounts(workspace_id) on delete cascade,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.instagram_cache enable row level security;
revoke all on public.instagram_cache from anon, authenticated;

-- Regra das conexões: cada empresa (workspace) tem as próprias redes sociais, usadas por todas as ferramentas dela,
-- e uma mesma conta do Instagram só pode estar conectada a uma empresa.
create unique index if not exists instagram_accounts_ig_user_id_key on public.instagram_accounts (ig_user_id) where ig_user_id <> '';

-- ID da pessoa no app (app-scoped), usado pela Meta nos pedidos de exclusão de dados.
alter table public.instagram_accounts add column if not exists ig_app_user_id text;
create index if not exists instagram_accounts_ig_app_user_id_idx on public.instagram_accounts (ig_app_user_id);

-- Por qual API a conta foi conectada: 'instagram' (login do Instagram, apps antigos) ou 'facebook' (login unificado da Meta, apps novos).
alter table public.instagram_accounts add column if not exists api_host text not null default 'instagram';
