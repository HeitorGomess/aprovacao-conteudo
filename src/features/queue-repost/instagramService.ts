import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../content-approval/contentService';
import type { RepostFormat } from './queueData';

/** Public data of the Instagram account connected to a workspace (the token never reaches the browser). */
export interface InstagramAccount {
  workspaceId: string;
  username: string;
  name: string;
  accountType: string;
  profilePictureUrl: string;
  followers: number | null;
  mediaCount: number | null;
  connectedAt: string;
  tokenExpiresAt: string | null;
}

export interface InstagramMedia {
  id: string;
  caption: string;
  type: RepostFormat;
  permalink: string;
  thumbnail: string;
  timestamp: string;
  likes: number;
  comments: number;
  reach: number | null;
  saves: number | null;
  shares: number | null;
  views: number | null;
  interactions: number | null;
  avgWatchMs: number | null;
}

export interface InstagramInsights {
  fetchedAt: string;
  profile: { username: string; name: string; accountType: string; profilePictureUrl: string; followers: number | null; mediaCount: number | null };
  bestTimesSource: 'online_followers' | 'engagement' | 'default';
  /** 7 weekdays (Dom..Sáb) × 24 hours, 0–1, São Paulo time. */
  heatmap: number[][];
  /** 7 weekdays × up to 3 "HH:00" slots. */
  bestTimes: string[][];
  account: { current: Record<string, number>; previous: Record<string, number> };
  media: InstagramMedia[];
  /** Absent in caches written before this field existed. */
  daily?: { reach: DailyPoint[]; followers: DailyPoint[] };
  /** Followers by age, gender, city and country, largest first. */
  demographics?: Partial<Record<'age' | 'gender' | 'city' | 'country', Array<{ label: string; value: number }>>>;
  warnings: string[];
}

export interface DailyPoint { date: string; value: number }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('instagram', { body });
  if (error) {
    let message = 'Não foi possível falar com o servidor do Instagram.';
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

export async function getInstagramAccount(workspaceId: string): Promise<InstagramAccount | null> {
  const { data, error } = await supabase
    .from('instagram_accounts')
    .select('workspace_id, username, name, account_type, profile_picture_url, followers_count, media_count, connected_at, token_expires_at')
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error && error.code !== 'PGRST116') throw new Error(error.message);
  if (!data) return null;
  return {
    workspaceId: data.workspace_id,
    username: data.username,
    name: data.name || '',
    accountType: data.account_type || '',
    profilePictureUrl: data.profile_picture_url || '',
    followers: data.followers_count,
    mediaCount: data.media_count,
    connectedAt: data.connected_at,
    tokenExpiresAt: data.token_expires_at,
  };
}

export async function isInstagramConfigured(): Promise<boolean> {
  const result = await call<{ configured: boolean }>({ action: 'status' });
  return Boolean(result.configured);
}

/** Sends the browser to Instagram's login; it comes back to this page with ?instagram=conectado|erro. */
export async function startInstagramConnect(workspaceId: string): Promise<void> {
  const url = new URL(window.location.href);
  ['instagram', 'instagram_msg'].forEach((param) => url.searchParams.delete(param));
  // Volta para a mesma tela e para a mesma empresa (?workspace=slug) de onde a conexão começou.
  if (!url.searchParams.has('connections')) url.searchParams.set('queue', '1');
  const result = await call<{ url: string }>({ action: 'start', workspaceId, returnUrl: url.toString() });
  window.location.assign(result.url);
}

export async function disconnectInstagram(workspaceId: string): Promise<void> {
  await call({ action: 'disconnect', workspaceId });
}

export async function getInstagramInsights(workspaceId: string, force = false): Promise<InstagramInsights> {
  return call<InstagramInsights>({ action: 'insights', workspaceId, force });
}

export interface PublishResult { mediaId: string; permalink: string; publishedAt: string }

/** Publishes JPEG images already in the bucket (see prepareInstagramImages): 1 = photo, 2–10 = carousel. */
export async function publishToInstagram(workspaceId: string, imagePaths: string[], caption: string): Promise<PublishResult> {
  return call<PublishResult>({ action: 'publish', workspaceId, imagePaths, caption });
}
