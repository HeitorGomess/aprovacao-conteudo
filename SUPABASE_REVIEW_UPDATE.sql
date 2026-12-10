-- Atualização: status "reprovado" e desfazer decisões de revisão.
-- Pode ser executado mais de uma vez com segurança. Também está incorporado ao SUPABASE_SETUP.sql.

-- 1) Revisores passam a ver publicações reprovadas.
drop policy if exists posts_select_workspace_members on public.posts;
create policy posts_select_workspace_members
  on public.posts
  for select
  to authenticated
  using (
    exists (
      select 1 from public.workspaces
      where workspaces.id = posts.workspace_id
        and workspaces.archived_at is null
    )
    and (exists (
      select 1 from public.workspace_members as member
      where member.workspace_id = posts.workspace_id
        and member.user_id = (select auth.uid())
        and (
          member.role in ('administrador', 'programador')
          or (
            member.role = 'revisor'
            and posts.data ->> 'status' in ('revisao', 'ajustes', 'aprovado', 'reprovado')
          )
        )
    )
    or exists (
      select 1 from public.panel_admins
      where panel_admins.user_id = (select auth.uid())
    ))
  );

-- 2) Revisores continuam vendo as imagens de publicações reprovadas.
create or replace function public.can_read_post_image(p_workspace_id text, p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_edit_post_images(p_workspace_id)
    or (
      (select auth.uid()) is not null
      and exists (
        select 1
        from public.posts
        join public.workspaces
          on workspaces.id = posts.workspace_id
          and workspaces.archived_at is null
        join public.workspace_members as members
          on members.workspace_id = posts.workspace_id
          and members.user_id = (select auth.uid())
          and members.role = 'revisor'
        where posts.workspace_id::text = p_workspace_id
          and posts.data ->> 'status' in ('revisao', 'ajustes', 'aprovado', 'reprovado')
          and (
            posts.data ->> 'coverData' = p_path
            or (
              pg_catalog.jsonb_typeof(posts.data -> 'additionalImages') = 'array'
              and posts.data -> 'additionalImages' ? p_path
            )
          )
      )
    );
$$;

-- 3) Parecer aceita "reprovado" (comentário obrigatório, como em ajustes).
create or replace function public.submit_review_decision(
  p_workspace_id uuid,
  p_post_id text,
  p_status text,
  p_comment text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_data jsonb;
  actor_name text;
  actor_email text;
  decision_at text := pg_catalog.to_char(
    pg_catalog.clock_timestamp() at time zone 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
  );
begin
  if not exists (
    select 1 from public.workspaces as target_workspace
    where target_workspace.id = p_workspace_id
      and target_workspace.archived_at is null
  ) then
    raise exception 'Empresa não encontrada ou arquivada.';
  end if;

  if (select auth.uid()) is null or (
    not exists (
      select 1 from public.workspace_members
      where workspace_id = p_workspace_id
        and user_id = (select auth.uid())
        and role in ('administrador', 'revisor')
    )
    and not exists (
      select 1 from public.panel_admins
      where user_id = (select auth.uid())
    )
  ) then
    raise exception 'Somente revisores e administradores desta empresa podem enviar pareceres.';
  end if;

  select
    coalesce(
      nullif(pg_catalog.btrim(users.raw_user_meta_data ->> 'full_name'), ''),
      nullif(pg_catalog.btrim(users.email), ''),
      'Usuário'
    ),
    coalesce(nullif(pg_catalog.btrim(users.email), ''), '')
  into actor_name, actor_email
  from auth.users as users
  where users.id = (select auth.uid());

  if p_status is null or p_status not in ('aprovado', 'ajustes', 'reprovado') then
    raise exception 'Decisão de revisão inválida.';
  end if;
  if p_status = 'ajustes' and pg_catalog.length(pg_catalog.btrim(coalesce(p_comment, ''))) = 0 then
    raise exception 'Escreva um comentário para registrar os ajustes necessários.';
  end if;
  if p_status = 'reprovado' and pg_catalog.length(pg_catalog.btrim(coalesce(p_comment, ''))) = 0 then
    raise exception 'Escreva um comentário explicando a reprovação.';
  end if;

  select data into post_data
  from public.posts
  where id = p_post_id and workspace_id = p_workspace_id
  for update;
  if not found then
    raise exception 'A publicação não existe nesta empresa.';
  end if;
  if post_data ->> 'status' is distinct from 'revisao' then
    raise exception 'Esta publicação não está aguardando revisão.';
  end if;

  update public.posts
  set data = post_data || pg_catalog.jsonb_build_object(
    'status', p_status,
    'updatedAt', decision_at,
    'history',
      (case
        when pg_catalog.jsonb_typeof(post_data -> 'history') = 'array' then post_data -> 'history'
        else '[]'::jsonb
      end) || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'status', p_status,
          'at', decision_at,
          'author', actor_name,
          'authorEmail', actor_email
        )
      ),
    'reviewComments',
      (case
        when pg_catalog.length(pg_catalog.btrim(coalesce(p_comment, ''))) = 0 then
          coalesce(post_data -> 'reviewComments', '[]'::jsonb)
        else
          (case
            when pg_catalog.jsonb_typeof(post_data -> 'reviewComments') = 'array' then post_data -> 'reviewComments'
            else '[]'::jsonb
          end) || pg_catalog.jsonb_build_array(
            pg_catalog.jsonb_build_object(
              'at', decision_at,
              'author', actor_name,
              'authorEmail', actor_email,
              'comment', pg_catalog.btrim(p_comment),
              'decision', p_status
            )
          )
      end)
  ),
  updated_at = pg_catalog.clock_timestamp()
  where id = p_post_id and workspace_id = p_workspace_id;
end;
$$;

-- 4) Desfazer aprovação, devolução ou reprovação: volta para "Em revisão".
--    Os pareceres escritos são mantidos; o histórico registra quem desfez.
create or replace function public.undo_review_decision(p_workspace_id uuid, p_post_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_data jsonb;
  previous_status text;
  actor_name text;
  actor_email text;
  undone_at text := pg_catalog.to_char(
    pg_catalog.clock_timestamp() at time zone 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
  );
begin
  if not exists (
    select 1 from public.workspaces as target_workspace
    where target_workspace.id = p_workspace_id
      and target_workspace.archived_at is null
  ) then
    raise exception 'Empresa não encontrada ou arquivada.';
  end if;

  if (select auth.uid()) is null or (
    not exists (
      select 1 from public.workspace_members
      where workspace_id = p_workspace_id
        and user_id = (select auth.uid())
        and role in ('administrador', 'revisor')
    )
    and not exists (
      select 1 from public.panel_admins
      where user_id = (select auth.uid())
    )
  ) then
    raise exception 'Somente revisores e administradores desta empresa podem desfazer pareceres.';
  end if;

  select
    coalesce(
      nullif(pg_catalog.btrim(users.raw_user_meta_data ->> 'full_name'), ''),
      nullif(pg_catalog.btrim(users.email), ''),
      'Usuário'
    ),
    coalesce(nullif(pg_catalog.btrim(users.email), ''), '')
  into actor_name, actor_email
  from auth.users as users
  where users.id = (select auth.uid());

  select data into post_data
  from public.posts
  where id = p_post_id and workspace_id = p_workspace_id
  for update;
  if not found then
    raise exception 'A publicação não existe nesta empresa.';
  end if;

  previous_status := post_data ->> 'status';
  if previous_status is null or previous_status not in ('aprovado', 'ajustes', 'reprovado') then
    raise exception 'Esta publicação não tem uma decisão de revisão para desfazer.';
  end if;

  update public.posts
  set data = post_data || pg_catalog.jsonb_build_object(
    'status', 'revisao',
    'updatedAt', undone_at,
    'history',
      (case
        when pg_catalog.jsonb_typeof(post_data -> 'history') = 'array' then post_data -> 'history'
        else '[]'::jsonb
      end) || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'status', 'revisao',
          'at', undone_at,
          'author', actor_name,
          'authorEmail', actor_email,
          'undoneStatus', previous_status
        )
      )
  ),
  updated_at = pg_catalog.clock_timestamp()
  where id = p_post_id and workspace_id = p_workspace_id;
end;
$$;

revoke all on function public.undo_review_decision(uuid, text) from public;
revoke all on function public.undo_review_decision(uuid, text) from anon;
grant execute on function public.undo_review_decision(uuid, text) to authenticated;

revoke all on function public.submit_review_decision(uuid, text, text, text) from public;
revoke all on function public.submit_review_decision(uuid, text, text, text) from anon;
grant execute on function public.submit_review_decision(uuid, text, text, text) to authenticated;

revoke all on function public.can_read_post_image(text, text) from public;
revoke all on function public.can_read_post_image(text, text) from anon;
grant execute on function public.can_read_post_image(text, text) to authenticated;

notify pgrst, 'reload schema';
