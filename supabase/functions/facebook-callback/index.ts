// OAuth redirect target for the Facebook login (Página da empresa).
// Facebook sends the browser here with ?code&state (or ?error). This function trades the code for a
// long-lived user token, lists the Pages the person manages and either links the only Page or
// asks the person to choose one (facebook=escolher&facebook_choice=<id>).
// Deployed with verify_jwt = false: the caller is Facebook's redirect, authenticated by the one-time state.
import { DEFAULT_RETURN_URL, IgError, adminClient, isAllowedReturnUrl } from '../_shared/instagram.ts';
import { FB_GRAPH, PAGE_FIELDS, fbConfig, fbFetch, savePage, type FbPage } from '../_shared/facebook.ts';

// Regra das conexões: cada empresa liga a própria Página, e a pessoa volta para a empresa que conectou.
function backTo(returnUrl: string, params: Record<string, string>, workspaceSlug?: string): Response {
  const url = new URL(isAllowedReturnUrl(returnUrl) ? returnUrl : DEFAULT_RETURN_URL);
  ['facebook', 'facebook_msg', 'facebook_choice'].forEach((key) => url.searchParams.delete(key));
  if (!url.searchParams.has('queue')) url.searchParams.set('connections', '1');
  if (workspaceSlug) url.searchParams.set('workspace', workspaceSlug);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value.slice(0, 220));
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } });
}

Deno.serve(async (req) => {
  const params = new URL(req.url).searchParams;
  const state = params.get('state') || '';
  const admin = adminClient();

  let returnUrl = DEFAULT_RETURN_URL;
  let workspaceId = '';
  let userId = '';
  if (state) {
    const { data } = await admin.from('facebook_oauth_states').delete().eq('state', state).select().maybeSingle();
    if (data && Date.now() - new Date(data.created_at).getTime() < 15 * 60 * 1000) {
      returnUrl = data.return_url;
      workspaceId = data.workspace_id;
      userId = data.user_id;
    }
  }
  if (!workspaceId) return backTo(returnUrl, { facebook: 'erro', facebook_msg: 'O pedido de conexão expirou. Tente conectar de novo.' });

  const { data: workspace } = await admin.from('workspaces').select('slug').eq('id', workspaceId).maybeSingle();
  const slug = typeof workspace?.slug === 'string' ? workspace.slug : undefined;
  const fail = (message: string) => backTo(returnUrl, { facebook: 'erro', facebook_msg: message }, slug);

  if (params.get('error')) {
    const denied = params.get('error_reason') === 'user_denied';
    return fail(denied ? 'A conexão foi cancelada no Facebook.' : params.get('error_description') || 'O Facebook recusou a conexão.');
  }
  const config = fbConfig();
  if (!config.configured) return fail('O app do Facebook ainda não foi configurado no servidor.');

  try {
    const code = params.get('code') || '';
    const short = await fbFetch<{ access_token: string }>(
      `${FB_GRAPH}/oauth/access_token?client_id=${encodeURIComponent(config.appId)}&redirect_uri=${encodeURIComponent(config.redirectUri)}&client_secret=${encodeURIComponent(config.appSecret)}&code=${encodeURIComponent(code)}`,
    );
    const long = await fbFetch<{ access_token: string; expires_in?: number }>(
      `${FB_GRAPH}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(config.appId)}&client_secret=${encodeURIComponent(config.appSecret)}&fb_exchange_token=${encodeURIComponent(short.access_token)}`,
    );
    const userToken = long.access_token;
    const userTokenExpiresAt = long.expires_in ? new Date(Date.now() + long.expires_in * 1000).toISOString() : null;
    const me = await fbFetch<{ id: string }>(`${FB_GRAPH}/me?fields=id&access_token=${encodeURIComponent(userToken)}`);
    const granted = await fbFetch<{ data?: Array<{ permission: string; status: string }> }>(`${FB_GRAPH}/me/permissions?access_token=${encodeURIComponent(userToken)}`);
    const permissions = (granted.data || []).filter((item) => item.status === 'granted').map((item) => item.permission);

    const pages: FbPage[] = [];
    let next: string | null = `${FB_GRAPH}/me/accounts?fields=${PAGE_FIELDS},access_token,tasks&limit=100&access_token=${encodeURIComponent(userToken)}`;
    for (let round = 0; next && round < 5; round += 1) {
      const body: { data?: FbPage[]; paging?: { next?: string } } = await fbFetch(next);
      pages.push(...(body.data || []));
      next = body.paging?.next || null;
    }
    if (!pages.length) {
      return fail('Nenhuma Página do Facebook foi liberada. Na tela do Facebook, marque a Página da empresa e permita o acesso.');
    }

    const base = { workspaceId, userId, fbUserId: String(me.id), permissions, userToken, userTokenExpiresAt };
    if (pages.length === 1) {
      await savePage(admin, { ...base, page: pages[0] });
      return backTo(returnUrl, { facebook: 'conectado' }, slug);
    }

    await admin.from('facebook_page_choices').delete().lt('created_at', new Date(Date.now() - 60 * 60 * 1000).toISOString());
    const { data: choice, error } = await admin.from('facebook_page_choices').insert({
      workspace_id: workspaceId,
      user_id: userId,
      fb_user_id: String(me.id),
      user_access_token: userToken,
      user_token_expires_at: userTokenExpiresAt,
      permissions,
      pages,
    }).select('id').single();
    if (error) throw error;
    return backTo(returnUrl, { facebook: 'escolher', facebook_choice: choice.id }, slug);
  } catch (error) {
    console.error('facebook-callback', error instanceof Error ? error.message : error);
    return fail(error instanceof IgError || error instanceof Error ? error.message : 'Não foi possível conectar o Facebook.');
  }
});
