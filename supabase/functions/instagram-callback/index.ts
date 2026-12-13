// OAuth redirect target for "Business Login for Instagram".
// Instagram sends the browser here with ?code&state (or ?error). This function trades the code for a
// long-lived token, stores it server-side and sends the person back to the app.
// Deployed with verify_jwt = false: the caller is Instagram's redirect, authenticated by the one-time state.
import {
  DEFAULT_RETURN_URL,
  adminClient,
  appConfig,
  fetchProfile,
  igFetch,
  isAllowedReturnUrl,
} from '../_shared/instagram.ts';

// Regra das conexões: cada empresa (workspace) tem as próprias redes sociais, e uma conta do Instagram
// só pode estar conectada a uma empresa. A pessoa volta sempre para a empresa que fez a conexão.
function backTo(returnUrl: string, status: 'conectado' | 'erro', message?: string, workspaceSlug?: string): Response {
  const url = new URL(isAllowedReturnUrl(returnUrl) ? returnUrl : DEFAULT_RETURN_URL);
  if (!url.searchParams.has('connections')) url.searchParams.set('queue', '1');
  if (workspaceSlug) url.searchParams.set('workspace', workspaceSlug);
  url.searchParams.set('instagram', status);
  if (message) url.searchParams.set('instagram_msg', message.slice(0, 180));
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
    const { data } = await admin.from('instagram_oauth_states').delete().eq('state', state).select().maybeSingle();
    if (data && Date.now() - new Date(data.created_at).getTime() < 15 * 60 * 1000) {
      returnUrl = data.return_url;
      workspaceId = data.workspace_id;
      userId = data.user_id;
    }
  }
  if (!workspaceId) return backTo(returnUrl, 'erro', 'O pedido de conexão expirou. Tente conectar de novo.');

  const { data: workspace } = await admin.from('workspaces').select('slug').eq('id', workspaceId).maybeSingle();
  const slug = typeof workspace?.slug === 'string' ? workspace.slug : undefined;
  const back = (status: 'conectado' | 'erro', message?: string) => backTo(returnUrl, status, message, slug);

  if (params.get('error')) {
    const denied = params.get('error_reason') === 'user_denied';
    return back('erro', denied ? 'A conexão foi cancelada no Instagram.' : params.get('error_description') || 'O Instagram recusou a conexão.');
  }

  const config = appConfig();
  if (!config.configured) return back('erro', 'O app do Instagram ainda não foi configurado no servidor.');

  try {
    const code = (params.get('code') || '').replace(/#_$/, '');
    const form = new URLSearchParams({
      client_id: config.appId,
      client_secret: config.appSecret,
      grant_type: 'authorization_code',
      redirect_uri: config.redirectUri,
      code,
    });
    const shortLived = await igFetch<Record<string, unknown>>('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form });
    const first = (Array.isArray(shortLived.data) ? shortLived.data[0] : shortLived) as Record<string, unknown>;
    const shortToken = String(first.access_token || '');
    const permissions = Array.isArray(first.permissions)
      ? first.permissions.map(String)
      : String(first.permissions || '').split(',').map((item) => item.trim()).filter(Boolean);
    if (!shortToken) throw new Error('O Instagram não devolveu o token de acesso.');

    const longLived = await igFetch<{ access_token: string; expires_in: number }>(
      `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(config.appSecret)}&access_token=${encodeURIComponent(shortToken)}`,
    );
    const profile = await fetchProfile(longLived.access_token);
    if (profile.account_type && !['BUSINESS', 'MEDIA_CREATOR', 'CREATOR'].includes(profile.account_type)) {
      return back('erro', 'Use uma conta profissional do Instagram (Empresa ou Criador de conteúdo).');
    }

    const igUserId = String(profile.user_id || profile.id || first.user_id || '');
    const { data: owner } = await admin.from('instagram_accounts')
      .select('workspace_id').eq('ig_user_id', igUserId).neq('workspace_id', workspaceId).maybeSingle();
    if (owner) {
      return back('erro', `@${profile.username} já está conectado a outra empresa no Space Social. Cada empresa tem a sua própria conta: desconecte na outra empresa antes de conectar aqui.`);
    }

    const now = new Date().toISOString();
    const { error: accountError } = await admin.from('instagram_accounts').upsert({
      workspace_id: workspaceId,
      ig_user_id: igUserId,
      ig_app_user_id: profile.id ? String(profile.id) : null,
      username: profile.username,
      name: profile.name || null,
      account_type: profile.account_type || null,
      profile_picture_url: profile.profile_picture_url || null,
      followers_count: profile.followers_count ?? null,
      media_count: profile.media_count ?? null,
      permissions,
      connected_by: userId,
      connected_at: now,
      token_expires_at: new Date(Date.now() + longLived.expires_in * 1000).toISOString(),
      updated_at: now,
    });
    if (accountError) {
      if (accountError.code === '23505') {
        return back('erro', `@${profile.username} já está conectado a outra empresa no Space Social. Desconecte na outra empresa antes de conectar aqui.`);
      }
      throw accountError;
    }
    const { error: tokenError } = await admin.from('instagram_tokens').upsert({
      workspace_id: workspaceId,
      access_token: longLived.access_token,
      refreshed_at: now,
    });
    if (tokenError) throw tokenError;
    await admin.from('instagram_cache').delete().eq('workspace_id', workspaceId);
    return back('conectado');
  } catch (error) {
    console.error('instagram-callback', error instanceof Error ? error.message : error);
    return back('erro', error instanceof Error ? error.message : 'Não foi possível conectar o Instagram.');
  }
});
