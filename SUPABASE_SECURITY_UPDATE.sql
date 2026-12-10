-- =============================================================================
-- Segurança e imagens dos conteúdos (dezembro de 2026)
-- Pode ser executado mais de uma vez. Também faz parte do SUPABASE_SETUP.sql.
-- =============================================================================

-- 1. Fotos de perfil e de empresa: ninguém pode mais LISTAR os arquivos dos buckets.
--    As fotos continuam abrindo pelo link público, porque os buckets são públicos;
--    o que some é a listagem, que revelava os IDs de todos os usuários e empresas.
drop policy if exists profile_avatars_public_read on storage.objects;
drop policy if exists profile_avatars_owner_read on storage.objects;
create policy profile_avatars_owner_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists workspace_avatars_public_read on storage.objects;
drop policy if exists workspace_avatars_admin_read on storage.objects;
create policy workspace_avatars_admin_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'workspace-avatars'
    and (select public.can_manage_workspace_avatar((storage.foldername(name))[1]))
  );

-- 2. Imagens dos conteúdos num bucket PRIVADO.
--    Caminho: <id da empresa>/<nome aleatório>.<extensão>. Só membros da empresa leem;
--    revisores só leem imagens de conteúdos que eles podem ver (em revisão, ajustes ou aprovados).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-images',
  'post-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_edit_post_images(p_workspace_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.workspaces
      where workspaces.id::text = p_workspace_id
        and workspaces.archived_at is null
        and (
          exists (
            select 1
            from public.workspace_members as members
            where members.workspace_id = workspaces.id
              and members.user_id = (select auth.uid())
              and members.role in ('administrador', 'programador')
          )
          or exists (
            select 1
            from public.panel_admins as admins
            where admins.user_id = (select auth.uid())
          )
        )
    );
$$;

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
          and posts.data ->> 'status' in ('revisao', 'ajustes', 'aprovado')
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

drop policy if exists post_images_read on storage.objects;
create policy post_images_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'post-images'
    and public.can_read_post_image((storage.foldername(name))[1], name)
  );

drop policy if exists post_images_insert on storage.objects;
create policy post_images_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'post-images'
    and (select public.can_edit_post_images((storage.foldername(name))[1]))
  );

drop policy if exists post_images_update on storage.objects;
create policy post_images_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'post-images'
    and (select public.can_edit_post_images((storage.foldername(name))[1]))
  )
  with check (
    bucket_id = 'post-images'
    and (select public.can_edit_post_images((storage.foldername(name))[1]))
  );

drop policy if exists post_images_delete on storage.objects;
create policy post_images_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'post-images'
    and (select public.can_edit_post_images((storage.foldername(name))[1]))
  );

-- 3. Pareceres de revisão só podem ser gravados pelas funções de revisão.
--    Antes, quem edita conteúdos podia gravar pareceres falsos (com o nome de um revisor)
--    salvando o conteúdo direto pela API. Agora, gravações diretas mantêm os pareceres
--    que já estavam no banco. As funções submit_review_decision e reset_review_comments
--    rodam como dono do banco e não são afetadas.
--    Esta função NÃO é security definer de propósito: current_user precisa ser quem gravou.
create or replace function public.protect_post_review_comments()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.data ? 'reviewComments' then
    new.data := pg_catalog.jsonb_set(new.data, '{reviewComments}', old.data -> 'reviewComments');
  else
    new.data := new.data - 'reviewComments';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_post_review_comments on public.posts;
create trigger protect_post_review_comments
  before insert or update on public.posts
  for each row execute function public.protect_post_review_comments();

-- 4. Visitantes sem login (anon) não acessam nenhuma tabela nem função do app,
--    e as funções internas não podem ser chamadas pela API.
revoke all on table
  public.posts,
  public.panel_editors,
  public.panel_admins,
  public.workspaces,
  public.workspace_members
from anon;

do $$
declare
  app_function record;
begin
  for app_function in
    select procs.oid::regprocedure as signature
    from pg_catalog.pg_proc as procs
    join pg_catalog.pg_namespace as namespaces on namespaces.oid = procs.pronamespace
    where namespaces.nspname = 'public'
      and not exists (
        select 1
        from pg_catalog.pg_depend as dependencies
        where dependencies.classid = 'pg_catalog.pg_proc'::regclass
          and dependencies.objid = procs.oid
          and dependencies.deptype = 'e'
      )
  loop
    execute pg_catalog.format('revoke execute on function %s from public, anon', app_function.signature);
  end loop;
end;
$$;

revoke execute on function public.ensure_personal_workspace_for_user(uuid) from authenticated;
revoke execute on function public.sync_primary_admin() from authenticated;
revoke execute on function public.protect_post_review_comments() from authenticated;

grant execute on function public.can_edit_post_images(text) to authenticated;
grant execute on function public.can_read_post_image(text, text) to authenticated;

notify pgrst, 'reload schema';
