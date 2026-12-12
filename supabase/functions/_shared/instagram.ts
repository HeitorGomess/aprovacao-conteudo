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

function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (keys.default) return keys.default;
  } catch { /* fall back to the legacy key */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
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

export async function fetchProfile(token: string): Promise<IgProfile> {
  return igFetch<IgProfile>(`${GRAPH}/me?fields=${PROFILE_FIELDS}&access_token=${encodeURIComponent(token)}`);
}

/**
 * Returns a valid long-lived token for the workspace, refreshing it when it is more than 24 h old
 * and expires within 10 days (Instagram tokens last 60 days and can be refreshed after 24 h).
 */
export async function getFreshToken(admin: SupabaseClient, workspaceId: string): Promise<string> {
  const { data: tokenRow } = await admin.from('instagram_tokens').select('access_token, refreshed_at').eq('workspace_id', workspaceId).maybeSingle();
  if (!tokenRow) throw new IgError('Instagram não conectado nesta empresa.', 404);
  const { data: account } = await admin.from('instagram_accounts').select('token_expires_at').eq('workspace_id', workspaceId).maybeSingle();
  const expiresAt = account?.token_expires_at ? new Date(account.token_expires_at).getTime() : 0;
  const refreshedAt = new Date(tokenRow.refreshed_at).getTime();
  const day = 24 * 60 * 60 * 1000;
  if (expiresAt && expiresAt < Date.now()) {
    throw new IgError('A conexão com o Instagram expirou. Conecte de novo em Conexões.', 401);
  }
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
