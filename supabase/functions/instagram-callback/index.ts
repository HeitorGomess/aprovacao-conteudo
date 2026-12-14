// OAuth redirect target for "Business Login for Instagram".
// Instagram sends the browser here with ?code&state (or ?error). This function trades the code for a
// long-lived token, stores it server-side and sends the person back to the app.
// Deployed with verify_jwt = false: the caller is Instagram's redirect, authenticated by the one-time state.
import {
  DEFAULT_RETURN_URL,
  FB_GRAPH_BASE,
  adminClient,
  appConfig,
  fetchProfile,
  igApi,
  igFetch,
  isAllowedReturnUrl,
  unifiedConfig,
  type IgProfile,
} from '../_shared/instagram.ts';

type Connected = {
  apiHost: 'instagram' | 'facebook';
  igUserId: string;
  appUserId: string | null;
  profile: IgProfile;
  token: string;
  expiresAt: string | null;
  permissions: string[];
};

/** Login do Instagram (apps antigos): api.instagram.com + graph.instagram.com. */
async function connectInstagramLogin(code: string): Promise<Connected> {
  const config = appConfig();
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
  return {
    apiHost: 'instagram',
    igUserId: String(profile.user_id || profile.id || first.user_id || ''),
    appUserId: profile.id ? String(profile.id) : null,
    profile,
    token: longLived.access_token,
    expiresAt: new Date(Date.now() + longLived.expires_in * 1000).toISOString(),
    permissions,
  };
}

/**
 * Login unificado (apps novos da Meta): Login do Facebook para Empresas com config_id.
 * O token sai de graph.facebook.com; a conta do Instagram liberada na tela da Meta é encontrada pelo
 * debug_token (granular_scopes), pelas contas atribuídas ao usuário do sistema ou pelas Páginas.
 */
async function connectUnifiedLogin(code: string): Promise<Connected> {
  const config = unifiedConfig();
  const exchanged = await igFetch<{ access_token: string; expires_in?: number }>(
    `${FB_GRAPH_BASE}/oauth/access_token?client_id=${encodeURIComponent(config.appId)}&client_secret=${encodeURIComponent(config.appSecret)}&redirect_uri=${encodeURIComponent(config.redirectUri)}&code=${encodeURIComponent(code)}`,
  );
  let token = exchanged.access_token;
  let expiresIn = exchanged.expires_in || 0;
  if (expiresIn && expiresIn < 7 * 24 * 3600) {
    // Token de usuário curto: troca pelo de 60 dias. Token de usuário do sistema não vence e não precisa.
    try {
      const long = await igFetch<{ access_token: string; expires_in?: number }>(
        `${FB_GRAPH_BASE}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(config.appId)}&client_secret=${encodeURIComponent(config.appSecret)}&fb_exchange_token=${encodeURIComponent(token)}`,
      );
      token = long.access_token;
      expiresIn = long.expires_in || 0;
    } catch (error) {
      console.warn('instagram-callback unified: fb_exchange_token', error instanceof Error ? error.message : error);
    }
  }

  const found: string[] = [];
  const trace: string[] = [];
  let appUserId: string | null = null;
  let permissions: string[] = [];
  try {
    const debug = await igFetch<{ data?: { user_id?: string; type?: string; scopes?: string[]; granular_scopes?: Array<{ scope: string; target_ids?: string[] }> } }>(
      `${FB_GRAPH_BASE}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(`${config.appId}|${config.appSecret}`)}`,
    );
    appUserId = debug.data?.user_id ? String(debug.data.user_id) : null;
    permissions = debug.data?.scopes || [];
    for (const item of debug.data?.granular_scopes || []) {
      if (item.scope.startsWith('instagram')) found.push(...(item.target_ids || []).map(String));
    }
    trace.push(`debug_token type=${debug.data?.type} scopes=${permissions.join(',')} ig_targets=${found.join(',') || '-'}`);
  } catch (error) {
    trace.push(`debug_token erro: ${error instanceof Error ? error.message : error}`);
  }
  if (!found.length) {
    try {
      const assigned = await igFetch<{ data?: Array<{ id: string }> }>(`${FB_GRAPH_BASE}/me/assigned_instagram_accounts?fields=id,username&access_token=${encodeURIComponent(token)}`);
      found.push(...(assigned.data || []).map((item) => String(item.id)));
      trace.push(`assigned_instagram_accounts=${found.join(',') || '-'}`);
    } catch (error) {
      trace.push(`assigned_instagram_accounts erro: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (!found.length) {
    try {
      const pages = await igFetch<{ data?: Array<{ instagram_business_account?: { id: string } }> }>(
        `${FB_GRAPH_BASE}/me/accounts?fields=instagram_business_account{id}&limit=100&access_token=${encodeURIComponent(token)}`,
      );
      for (const page of pages.data || []) if (page.instagram_business_account?.id) found.push(String(page.instagram_business_account.id));
      trace.push(`me/accounts ig=${found.join(',') || '-'}`);
    } catch (error) {
      trace.push(`me/accounts erro: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log('instagram-callback unified discovery', trace.join(' | '));
  const igUserId = [...new Set(found)][0];
  if (!igUserId) {
    throw new Error('A Meta não liberou nenhuma conta do Instagram. Na tela da Meta, selecione a conta do Instagram da empresa e permita o acesso.');
  }
  const profile = await fetchProfile(token, igApi('facebook', igUserId));
  return {
    apiHost: 'facebook',
    igUserId,
    appUserId,
    profile,
    token,
    expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
    permissions,
  };
}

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

  const unified = unifiedConfig();
  if (!appConfig().configured && !unified.configured) return back('erro', 'O app da Meta ainda não foi configurado no servidor.');

  try {
    const code = (params.get('code') || '').replace(/#_$/, '');
    const connected = unified.configured ? await connectUnifiedLogin(code) : await connectInstagramLogin(code);
    const { profile, igUserId } = connected;
    if (!igUserId) throw new Error('A Meta não devolveu a conta do Instagram.');
    if (profile.account_type && !['BUSINESS', 'MEDIA_CREATOR', 'CREATOR'].includes(profile.account_type)) {
      return back('erro', 'Use uma conta profissional do Instagram (Empresa ou Criador de conteúdo).');
    }

    const { data: owner } = await admin.from('instagram_accounts')
      .select('workspace_id').eq('ig_user_id', igUserId).neq('workspace_id', workspaceId).maybeSingle();
    if (owner) {
      return back('erro', `@${profile.username} já está conectado a outra empresa no Space Social. Cada empresa tem a sua própria conta: desconecte na outra empresa antes de conectar aqui.`);
    }

    const now = new Date().toISOString();
    const { error: accountError } = await admin.from('instagram_accounts').upsert({
      workspace_id: workspaceId,
      ig_user_id: igUserId,
      ig_app_user_id: connected.appUserId,
      api_host: connected.apiHost,
      username: profile.username,
      name: profile.name || null,
      account_type: profile.account_type || null,
      profile_picture_url: profile.profile_picture_url || null,
      followers_count: profile.followers_count ?? null,
      media_count: profile.media_count ?? null,
      permissions: connected.permissions,
      connected_by: userId,
      connected_at: now,
      token_expires_at: connected.expiresAt,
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
      access_token: connected.token,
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
