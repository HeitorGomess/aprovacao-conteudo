// Shared helpers for the Facebook (Página da empresa) Edge Functions.
// Secrets expected in Supabase → Edge Functions → Secrets (same Meta app as the Instagram login):
//   FACEBOOK_APP_ID       Meta app ID (App settings → Basic)
//   FACEBOOK_APP_SECRET   Meta app secret (never in the browser)
// Optional: FACEBOOK_LOGIN_CONFIG_ID (Facebook Login for Business configuration), FACEBOOK_GRAPH_VERSION.
import { IgError } from './instagram.ts';

export const FB_GRAPH_VERSION = Deno.env.get('FACEBOOK_GRAPH_VERSION') || 'v24.0';
export const FB_GRAPH = `https://graph.facebook.com/${FB_GRAPH_VERSION}`;
export const FB_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'read_insights',
  'pages_manage_posts',
  'business_management',
];
export const PAGE_FIELDS = 'id,name,category,link,picture{url},followers_count,fan_count';

export function fbConfig() {
  const appId = Deno.env.get('FACEBOOK_APP_ID') || '';
  const appSecret = Deno.env.get('FACEBOOK_APP_SECRET') || '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  return {
    appId,
    appSecret,
    loginConfigId: Deno.env.get('FACEBOOK_LOGIN_CONFIG_ID') || '',
    configured: Boolean(appId && appSecret),
    redirectUri: `${supabaseUrl}/functions/v1/facebook-callback`,
  };
}

/** GET/POST against the Facebook Graph API and surface Meta's error message. */
export async function fbFetch<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok || body.error) {
    const error = (body.error as Record<string, unknown> | undefined) || {};
    throw new IgError(String(error.message || `Facebook respondeu ${response.status}`), response.status, Number(error.code) || undefined);
  }
  return body as T;
}

export type FbPage = {
  id: string;
  name: string;
  category?: string;
  link?: string;
  picture?: { data?: { url?: string } };
  followers_count?: number;
  fan_count?: number;
  access_token?: string;
  tasks?: string[];
};

/** Public fields of a page, as stored in facebook_pages and shown in the app (never the token). */
export function publicPage(page: FbPage) {
  return {
    id: String(page.id),
    name: page.name,
    category: page.category || null,
    link: page.link || `https://www.facebook.com/${page.id}`,
    pictureUrl: page.picture?.data?.url || null,
    followers: page.followers_count ?? page.fan_count ?? null,
    canPublish: !page.tasks || page.tasks.includes('CREATE_CONTENT') || page.tasks.includes('MANAGE'),
  };
}

export const TAKEN_MESSAGE = (name: string) =>
  `A Página ${name} já está ligada a outra empresa no Space Social. Cada empresa tem a sua própria Página: desconecte na outra empresa antes de ligar aqui.`;

type Admin = ReturnType<typeof import('./instagram.ts').adminClient>;

/** Links one Facebook Page to the workspace (one page per workspace, one workspace per page). */
export async function savePage(admin: Admin, input: {
  workspaceId: string;
  userId: string;
  fbUserId: string | null;
  permissions: string[];
  page: FbPage;
  userToken: string | null;
  userTokenExpiresAt: string | null;
}): Promise<void> {
  const { page } = input;
  if (!page.access_token) throw new IgError('O Facebook não liberou o acesso a esta Página. Confira se você é administrador dela.', 400);
  const { data: owner } = await admin.from('facebook_pages').select('workspace_id')
    .eq('page_id', String(page.id)).neq('workspace_id', input.workspaceId).maybeSingle();
  if (owner) throw new IgError(TAKEN_MESSAGE(page.name), 409);

  const info = publicPage(page);
  const now = new Date().toISOString();
  const { error: pageError } = await admin.from('facebook_pages').upsert({
    workspace_id: input.workspaceId,
    page_id: info.id,
    name: info.name,
    category: info.category,
    picture_url: info.pictureUrl,
    link: info.link,
    followers_count: info.followers,
    fb_user_id: input.fbUserId,
    permissions: input.permissions,
    connected_by: input.userId,
    connected_at: now,
    updated_at: now,
  });
  if (pageError) {
    if (pageError.code === '23505') throw new IgError(TAKEN_MESSAGE(page.name), 409);
    throw pageError;
  }
  const { error: tokenError } = await admin.from('facebook_tokens').upsert({
    workspace_id: input.workspaceId,
    page_access_token: page.access_token,
    user_access_token: input.userToken,
    user_token_expires_at: input.userTokenExpiresAt,
    refreshed_at: now,
  });
  if (tokenError) throw tokenError;
}
