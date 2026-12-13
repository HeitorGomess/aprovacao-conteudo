import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../content-approval/contentService';

/** Public data of the Facebook Page linked to a workspace (the token never reaches the browser). */
export interface FacebookPage {
  workspaceId: string;
  pageId: string;
  name: string;
  category: string;
  pictureUrl: string;
  link: string;
  followers: number | null;
  connectedAt: string;
}

/** A Page offered after the Facebook login, when the person manages more than one. */
export interface FacebookPageOption {
  id: string;
  name: string;
  category: string | null;
  pictureUrl: string | null;
  followers: number | null;
  canPublish: boolean;
  takenByAnotherWorkspace: boolean;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('facebook', { body });
  if (error) {
    let message = 'Não foi possível falar com o servidor do Facebook.';
    if (error instanceof FunctionsHttpError) {
      try {
        const payload = await error.context.json();
        if (payload?.error) message = String(payload.error);
      } catch { /* keep the generic message */ }
    }
    throw new Error(message);
  }
  return data as T;
}

export async function getFacebookPage(workspaceId: string): Promise<FacebookPage | null> {
  const { data, error } = await supabase
    .from('facebook_pages')
    .select('workspace_id, page_id, name, category, picture_url, link, followers_count, connected_at')
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error && error.code !== 'PGRST116') throw new Error(error.message);
  if (!data) return null;
  return {
    workspaceId: data.workspace_id,
    pageId: data.page_id,
    name: data.name,
    category: data.category || '',
    pictureUrl: data.picture_url || '',
    link: data.link || '',
    followers: data.followers_count,
    connectedAt: data.connected_at,
  };
}

export async function isFacebookConfigured(): Promise<boolean> {
  const result = await call<{ configured: boolean }>({ action: 'status' });
  return Boolean(result.configured);
}

/** Sends the browser to Facebook's login; it comes back with ?facebook=conectado|escolher|erro. */
export async function startFacebookConnect(workspaceId: string): Promise<void> {
  const url = new URL(window.location.href);
  ['facebook', 'facebook_msg', 'facebook_choice', 'instagram', 'instagram_msg'].forEach((param) => url.searchParams.delete(param));
  const result = await call<{ url: string }>({ action: 'start', workspaceId, returnUrl: url.toString() });
  window.location.assign(result.url);
}

export async function getFacebookChoices(workspaceId: string, choiceId: string): Promise<FacebookPageOption[]> {
  const result = await call<{ pages: FacebookPageOption[] }>({ action: 'choices', workspaceId, choiceId });
  return result.pages;
}

export async function selectFacebookPage(workspaceId: string, choiceId: string, pageId: string): Promise<void> {
  await call({ action: 'select', workspaceId, choiceId, pageId });
}

export async function refreshFacebookPage(workspaceId: string): Promise<void> {
  await call({ action: 'refresh', workspaceId });
}

export async function disconnectFacebook(workspaceId: string): Promise<void> {
  await call({ action: 'disconnect', workspaceId });
}
