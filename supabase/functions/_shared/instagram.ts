// Shared helpers for the Instagram (API with Instagram Login) Edge Functions.
// Secrets expected in Supabase → Edge Functions → Secrets:
//   INSTAGRAM_APP_ID      Instagram app ID (Meta app → Instagram → API setup with Instagram login)
//   INSTAGRAM_APP_SECRET  Instagram app secret (never in the browser)
// Optional: INSTAGRAM_GRAPH_VERSION (default below), APP_ALLOWED_ORIGINS (comma separated).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const GRAPH_VERSION = Deno.env.get('INSTAGRAM_GRAPH_VERSION') || 'v24.0';
export const GRAPH = `https://graph.instagram.com/${GRAPH_VERSION}`;
export const SCOPES = [
  'instagram_business_basic',
  'instagram_business_manage_insights',
  'instagram_business_content_publish',
];

const DEFAULT_ORIGINS = [
  'https://spacesocial.com.br',
  'https://www.spacesocial.com.br',
  'https://heitorgomess.github.io',
  'http://localhost:5173',
  'http://localhost:4173',
];

export function allowedOrigins(): string[] {
  const extra = (Deno.env.get('APP_ALLOWED_ORIGINS') || '').split(',').map((item) => item.trim()).filter(Boolean);
  return [...DEFAULT_ORIGINS, ...extra];
}

export function isAllowedReturnUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return allowedOrigins().includes(url.origin);
  } catch {
    return false;
  }
}

export const DEFAULT_RETURN_URL = 'https://spacesocial.com.br/';

export function appConfig() {
  const appId = Deno.env.get('INSTAGRAM_APP_ID') || '';
  const appSecret = Deno.env.get('INSTAGRAM_APP_SECRET') || '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  return {
    appId,
    appSecret,
    configured: Boolean(appId && appSecret),
    redirectUri: `${supabaseUrl}/functions/v1/instagram-callback`,
  };
}

/**
 * Login unificado (apps da Meta criados a partir do fim de 2026): o Instagram é conectado pelo
 * Login do Facebook para Empresas com uma configuração (config_id), e os dados vêm de graph.facebook.com.
 *   FACEBOOK_APP_ID, FACEBOOK_APP_SECRET  ID e chave secreta do app (Configurações do app → Básico)
 *   INSTAGRAM_LOGIN_CONFIG_ID             ID da configuração de login com a conta do Instagram
 */
export const FB_GRAPH_BASE = `https://graph.facebook.com/${Deno.env.get('FACEBOOK_GRAPH_VERSION') || 'v24.0'}`;

/** IDs da Meta são só números: tira espaços, aspas e quebras de linha coladas junto no Supabase. */
export function metaId(name: string): string {
  return (Deno.env.get(name) || '').replace(/[^0-9]/g, '');
}

export function unifiedConfig() {
  const appId = metaId('FACEBOOK_APP_ID');
  const appSecret = (Deno.env.get('FACEBOOK_APP_SECRET') || '').trim();
  const configId = metaId('INSTAGRAM_LOGIN_CONFIG_ID');
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  return {
    appId,
    appSecret,
    configId,
    configured: Boolean(appId && appSecret && configId),
    redirectUri: `${supabaseUrl}/functions/v1/instagram-callback`,
  };
}

/** Where to read an account: graph.instagram.com/me (login do Instagram) or graph.facebook.com/<ig id> (login unificado). */
export type IgApi = { base: string; node: string; unified: boolean };

export function igApi(apiHost: string | null | undefined, igUserId: string): IgApi {
  return apiHost === 'facebook'
    ? { base: FB_GRAPH_BASE, node: igUserId, unified: true }
    : { base: GRAPH, node: 'me', unified: false };
}

function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (keys.default) return keys.default;
  } catch { /* fall back to the legacy key */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

/**
 * Cliente com a chave secreta (ignora o RLS). As chaves novas (sb_secret_…) não são JWT: só podem ir no
 * cabeçalho apikey. O supabase-js também as manda em "Authorization: Bearer", e aí o banco recusa a
 * consulta (Invalid JWT); este fetch tira esse cabeçalho quando ele é a própria chave secreta.
 * O JWT do usuário (auth.getUser) continua passando.
 */
export function adminClient(): SupabaseClient {
  const key = secretKey();
  const fetchWithApiKeyOnly: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (key.startsWith('sb_') && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
    return fetch(input, { ...init, headers });
  };
  return createClient(Deno.env.get('SUPABASE_URL')!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchWithApiKeyOnly },
  });
}

export class IgError extends Error {
  constructor(message: string, public status = 400, public code?: number) {
    super(message);
  }
}

/** GET/POST against the Instagram Graph API and surface Meta's error message. */
export async function igFetch<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok || body.error || body.error_message) {
    const error = (body.error as Record<string, unknown> | undefined) || {};
    const message = String(error.message || body.error_message || body.error_description || `Instagram respondeu ${response.status}`);
    throw new IgError(message, response.status, Number(error.code || body.code) || undefined);
  }
  return body as T;
}

export type IgProfile = {
  user_id?: string;
  id?: string;
  username: string;
  name?: string;
  account_type?: string;
  profile_picture_url?: string;
  followers_count?: number;
  media_count?: number;
};

export const PROFILE_FIELDS = 'user_id,username,name,account_type,profile_picture_url,followers_count,follows_count,media_count';

export const UNIFIED_PROFILE_FIELDS = 'id,username,name,profile_picture_url,followers_count,media_count';

export async function fetchProfile(token: string, api?: IgApi): Promise<IgProfile> {
  if (api?.unified) {
    const profile = await igFetch<IgProfile>(`${api.base}/${api.node}?fields=${UNIFIED_PROFILE_FIELDS}&access_token=${encodeURIComponent(token)}`);
    return { ...profile, user_id: profile.id, account_type: profile.account_type || 'BUSINESS' };
  }
  return igFetch<IgProfile>(`${GRAPH}/me?fields=${PROFILE_FIELDS}&access_token=${encodeURIComponent(token)}`);
}

/**
 * Returns a valid long-lived token for the workspace, refreshing it when it is more than 24 h old
 * and expires within 10 days (Instagram tokens last 60 days and can be refreshed after 24 h).
 */
export async function getFreshToken(admin: SupabaseClient, workspaceId: string): Promise<string> {
  const { data: tokenRow } = await admin.from('instagram_tokens').select('access_token, refreshed_at').eq('workspace_id', workspaceId).maybeSingle();
  if (!tokenRow) throw new IgError('Instagram não conectado nesta empresa.', 404);
  const { data: account } = await admin.from('instagram_accounts').select('token_expires_at, api_host').eq('workspace_id', workspaceId).maybeSingle();
  const expiresAt = account?.token_expires_at ? new Date(account.token_expires_at).getTime() : 0;
  const refreshedAt = new Date(tokenRow.refreshed_at).getTime();
  const day = 24 * 60 * 60 * 1000;
  if (expiresAt && expiresAt < Date.now()) {
    throw new IgError('A conexão com o Instagram expirou. Conecte de novo em Conexões.', 401);
  }
  // Login unificado: o token é do usuário do sistema (não vence) ou de 60 dias; não há renovação pelo graph.instagram.com.
  if (account?.api_host === 'facebook') return tokenRow.access_token;
  if (expiresAt && expiresAt - Date.now() < 10 * day && Date.now() - refreshedAt > day) {
    const refreshed = await igFetch<{ access_token: string; expires_in: number }>(
      `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(tokenRow.access_token)}`,
    );
    await admin.from('instagram_tokens').update({ access_token: refreshed.access_token, refreshed_at: new Date().toISOString() }).eq('workspace_id', workspaceId);
    await admin.from('instagram_accounts').update({
      token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('workspace_id', workspaceId);
    return refreshed.access_token;
  }
  return tokenRow.access_token;
}

export function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}
