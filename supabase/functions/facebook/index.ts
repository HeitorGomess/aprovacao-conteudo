// Conexão do Facebook (Página da empresa).
// POST { action, workspaceId, ... } with the user's Supabase session (Authorization: Bearer <jwt>).
//   status      → whether the Facebook app secrets are configured on the server
//   start       → returns the Facebook login URL (admins/programadores of the workspace)
//   choices     → Pages offered after the login, when the person manages more than one (no tokens)
//   select      → links the chosen Page to the workspace
//   refresh     → reloads the Page's public data (name, picture, followers)
//   disconnect  → removes the Page and its token from the workspace
// Deployed with verify_jwt = false and authorized in code.
import { IgError, adminClient, allowedOrigins, isAllowedReturnUrl, json } from '../_shared/instagram.ts';
import { FB_GRAPH, FB_GRAPH_VERSION, FB_SCOPES, PAGE_FIELDS, fbConfig, fbFetch, publicPage, savePage, type FbPage } from '../_shared/facebook.ts';

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': allowedOrigins().includes(origin) ? origin : allowedOrigins()[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

type Admin = ReturnType<typeof adminClient>;

async function roleFor(admin: Admin, userId: string, workspaceId: string): Promise<string | null> {
  const { data: systemAdmin, error: adminError } = await admin.from('panel_admins').select('user_id').eq('user_id', userId).maybeSingle();
  if (adminError) throw new IgError(`Não foi possível conferir o acesso (${adminError.message}).`, 500);
  if (systemAdmin) return 'system';
  const { data: member, error: memberError } = await admin.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle();
  if (memberError) throw new IgError(`Não foi possível conferir o acesso (${memberError.message}).`, 500);
  return member?.role || null;
}

async function loadChoice(admin: Admin, choiceId: string, workspaceId: string, userId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(choiceId)) throw new IgError('Escolha inválida.');
  const { data } = await admin.from('facebook_page_choices').select('*').eq('id', choiceId).maybeSingle();
  if (!data || data.workspace_id !== workspaceId || data.user_id !== userId || Date.now() - new Date(data.created_at).getTime() > 30 * 60 * 1000) {
    throw new IgError('A escolha da Página expirou. Conecte o Facebook de novo.', 410);
  }
  return data as { id: string; fb_user_id: string | null; user_access_token: string; user_token_expires_at: string | null; permissions: string[]; pages: FbPage[] };
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405, cors);

  const admin = adminClient();
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: auth } = await admin.auth.getUser(jwt);
    const user = auth?.user;
    if (!user) throw new IgError('Sessão expirada. Entre de novo.', 401);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    const config = fbConfig();
    if (action === 'status') return json({ configured: config.configured }, 200, cors);

    const workspaceId = String(body.workspaceId || '');
    if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) throw new IgError('Empresa inválida.');
    const role = await roleFor(admin, user.id, workspaceId);
    if (!role) throw new IgError('Você não tem acesso a esta empresa.', 403);
    const canManage = role === 'administrador' || role === 'programador' || role === 'system';
    if (action !== 'refresh' && !canManage) throw new IgError('Somente administradores e programadores gerenciam a conexão do Facebook.', 403);

    if (action === 'start') {
      if (!config.configured) throw new IgError('O app do Facebook ainda não foi configurado no servidor (FACEBOOK_APP_ID e FACEBOOK_APP_SECRET).', 503);
      const returnUrl = String(body.returnUrl || '');
      if (!isAllowedReturnUrl(returnUrl)) throw new IgError('Endereço de retorno não permitido.');
      const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      await admin.from('facebook_oauth_states').delete().lt('created_at', new Date(Date.now() - 60 * 60 * 1000).toISOString());
      const { error } = await admin.from('facebook_oauth_states').insert({ state, workspace_id: workspaceId, user_id: user.id, return_url: returnUrl });
      if (error) throw error;
      const url = new URL(`https://www.facebook.com/${FB_GRAPH_VERSION}/dialog/oauth`);
      url.searchParams.set('client_id', config.appId);
      url.searchParams.set('redirect_uri', config.redirectUri);
      url.searchParams.set('state', state);
      url.searchParams.set('response_type', 'code');
      if (config.loginConfigId) {
        // Facebook Login for Business: as permissões vêm da configuração criada no app da Meta.
        url.searchParams.set('config_id', config.loginConfigId);
        url.searchParams.set('override_default_response_type', 'true');
      } else {
        url.searchParams.set('scope', FB_SCOPES.join(','));
        url.searchParams.set('auth_type', 'rerequest');
      }
      return json({ url: url.toString() }, 200, cors);
    }

    if (action === 'choices') {
      const choice = await loadChoice(admin, String(body.choiceId || ''), workspaceId, user.id);
      const ids = choice.pages.map((page) => String(page.id));
      const { data: taken } = await admin.from('facebook_pages').select('page_id, workspace_id').in('page_id', ids);
      const takenElsewhere = new Set((taken || []).filter((row) => row.workspace_id !== workspaceId).map((row) => row.page_id));
      return json({
        pages: choice.pages.map((page) => ({ ...publicPage(page), takenByAnotherWorkspace: takenElsewhere.has(String(page.id)) })),
      }, 200, cors);
    }

    if (action === 'select') {
      const choice = await loadChoice(admin, String(body.choiceId || ''), workspaceId, user.id);
      const page = choice.pages.find((item) => String(item.id) === String(body.pageId || ''));
      if (!page) throw new IgError('Página não encontrada nesta escolha.');
      await savePage(admin, {
        workspaceId,
        userId: user.id,
        fbUserId: choice.fb_user_id,
        permissions: choice.permissions,
        page,
        userToken: choice.user_access_token,
        userTokenExpiresAt: choice.user_token_expires_at,
      });
      await admin.from('facebook_page_choices').delete().eq('id', choice.id);
      return json({ ok: true }, 200, cors);
    }

    if (action === 'refresh') {
      const { data: tokenRow } = await admin.from('facebook_tokens').select('page_access_token').eq('workspace_id', workspaceId).maybeSingle();
      if (!tokenRow) throw new IgError('Facebook não conectado nesta empresa.', 404);
      const { data: row } = await admin.from('facebook_pages').select('page_id').eq('workspace_id', workspaceId).single();
      if (!row) throw new IgError("Facebook não conectado nesta empresa.", 404);
      const page = await fbFetch<FbPage>(`${FB_GRAPH}/${row.page_id}?fields=${PAGE_FIELDS}&access_token=${encodeURIComponent(tokenRow.page_access_token)}`);
      const info = publicPage(page);
      await admin.from('facebook_pages').update({
        name: info.name, category: info.category, picture_url: info.pictureUrl, link: info.link,
        followers_count: info.followers, updated_at: new Date().toISOString(),
      }).eq('workspace_id', workspaceId);
      return json({ ok: true }, 200, cors);
    }

    if (action === 'disconnect') {
      const { error } = await admin.from('facebook_pages').delete().eq('workspace_id', workspaceId);
      if (error) throw error;
      return json({ ok: true }, 200, cors);
    }

    throw new IgError('Ação desconhecida.');
  } catch (error) {
    const status = error instanceof IgError ? error.status : 500;
    const message = error instanceof Error ? error.message : 'Erro inesperado.';
    if (status >= 500) console.error('facebook', message);
    return json({ error: message }, status >= 400 && status < 600 ? status : 500, cors);
  }
});
