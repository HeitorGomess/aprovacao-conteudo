import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../content-approval/contentService';
import type { FunnelStage } from '../content-approval/types';
import { formatNumber, type RepostFormat, type RepostSuggestion } from './queueData';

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
  warnings: string[];
}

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

/* ---------- Sugestões de repost a partir dos posts reais ---------- */

const FUNDO_WORDS = /(link na bio|or[çc]amento|agend|whats|chama no direct|me chama|compre|compra|vagas|inscri|consultoria|servi[çc]o|pre[çc]o|valor|desconto|cupom|promo)/i;

function median(values: number[]): number {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : 0;
}

function titleFrom(caption: string, timestamp: string): string {
  const line = caption.split('\n').map((text) => text.replace(/#[\p{L}\p{N}_]+/gu, '').trim()).find(Boolean) || '';
  if (!line) return `Publicação de ${new Date(timestamp).toLocaleDateString('pt-BR')}`;
  return line.length > 90 ? `${line.slice(0, 87).trimEnd()}…` : line;
}

function monthsAgo(timestamp: string): number {
  return Math.max(0, Math.round((Date.now() - new Date(timestamp).getTime()) / (30 * 24 * 3600 * 1000)));
}

export interface SuggestionRules {
  mix: Record<FunnelStage, number>;
  restDays: number;
  leadWeight: number;
  formats: RepostFormat[];
  blocked: string[];
}

export type RealSuggestion = RepostSuggestion;

/**
 * Picks 5 posts for today and 5 for tomorrow from the profile's own history.
 * Score: reach, saves and shares against the profile's median; the lead weight goes to conversation
 * signals (comments and shares) until a CRM connection supplies real leads.
 */
export function buildSuggestions(media: InstagramMedia[], rules: SuggestionRules, timesFor: (offset: number) => string[]): RealSuggestion[] {
  const restMs = rules.restDays * 24 * 3600 * 1000;
  const blocked = rules.blocked.map((theme) => theme.toLowerCase());
  const eligible = media.filter((item) => item.timestamp
    && Date.now() - new Date(item.timestamp).getTime() >= restMs
    && rules.formats.includes(item.type)
    && !blocked.some((theme) => item.caption.toLowerCase().includes(theme)));
  if (!eligible.length) return [];

  const reachOf = (item: InstagramMedia) => item.reach ?? item.views ?? item.likes * 10;
  const savesOf = (item: InstagramMedia) => item.saves ?? 0;
  const sharesOf = (item: InstagramMedia) => item.shares ?? 0;
  const talkOf = (item: InstagramMedia) => item.comments + sharesOf(item);
  const rate = (value: number, item: InstagramMedia) => value / Math.max(1, reachOf(item));
  const all = media.length ? media : eligible;
  const reachMedian = Math.max(1, median(all.map(reachOf)));
  const saveMedian = Math.max(0.0001, median(all.map((item) => rate(savesOf(item), item))));
  const shareMedian = Math.max(0.0001, median(all.map((item) => rate(sharesOf(item), item))));
  const talkMedian = Math.max(0.0001, median(all.map((item) => rate(talkOf(item), item))));
  const reachP90 = percentile(all.map(reachOf), 0.9);
  const saveP80 = percentile(all.map((item) => rate(savesOf(item), item)), 0.8);
  const shareP80 = percentile(all.map((item) => rate(sharesOf(item), item)), 0.8);
  const cap = (value: number) => Math.min(1, value / 2);
  const leadShare = rules.leadWeight / 100;

  const scored = eligible.map((item) => {
    const reachScore = cap(reachOf(item) / reachMedian);
    const saveScore = cap(rate(savesOf(item), item) / saveMedian);
    const shareScore = cap(rate(sharesOf(item), item) / shareMedian);
    const talkScore = cap(rate(talkOf(item), item) / talkMedian);
    const quality = 0.4 * reachScore + 0.35 * saveScore + 0.25 * shareScore;
    const score = Math.round(40 + 59 * ((1 - leadShare) * quality + leadShare * talkScore));
    const funnel: FunnelStage = FUNDO_WORDS.test(item.caption)
      ? 'fundo'
      : item.type === 'carrossel' || rate(savesOf(item), item) >= saveMedian * 1.2 ? 'meio' : 'topo';
    return { item, score, funnel };
  }).sort((a, b) => b.score - a.score);

  const used = new Set<string>();
  const pickDay = (): typeof scored => {
    const picked: typeof scored = [];
    (Object.entries(rules.mix) as Array<[FunnelStage, number]>).forEach(([stage, count]) => {
      scored.filter((entry) => entry.funnel === stage && !used.has(entry.item.id)).slice(0, count).forEach((entry) => {
        picked.push(entry);
        used.add(entry.item.id);
      });
    });
    for (const entry of scored) {
      if (picked.length >= 5) break;
      if (!used.has(entry.item.id)) { picked.push(entry); used.add(entry.item.id); }
    }
    return picked.sort((a, b) => b.score - a.score);
  };

  return [0, 1].flatMap((day) => pickDay().map(({ item, score, funnel }, index): RealSuggestion => {
    const reach = reachOf(item);
    const saves = savesOf(item);
    const shares = sharesOf(item);
    const engagementBase = item.interactions ?? item.likes + item.comments + saves + shares;
    const saveTimes = rate(saves, item) / saveMedian;
    const tags: string[] = [];
    if (reach >= reachP90 && reach > 0) tags.push('Top 10% alcance');
    if (saves > 0 && rate(saves, item) >= saveP80) tags.push('Alto salvamento');
    if (shares > 0 && rate(shares, item) >= shareP80) tags.push('Muito compartilhado');
    if (monthsAgo(item.timestamp) >= 12) tags.push('Mais de 1 ano');
    const months = monthsAgo(item.timestamp);
    const reasons = [
      months >= 1 ? `não aparece no feed há ${months} ${months === 1 ? 'mês' : 'meses'}` : 'já cumpriu o descanso mínimo',
      reach >= reachMedian * 1.3 ? `alcançou ${formatNumber(reach)} contas (${(reach / reachMedian).toFixed(1).replace('.', ',')}× a média do perfil)` : '',
      saves > 0 && saveTimes >= 1.2 ? `foi salvo ${formatNumber(saves)} vezes (${saveTimes.toFixed(1).replace('.', ',')}× a média)` : '',
      shares > 0 && rate(shares, item) >= shareMedian * 1.2 ? `teve ${formatNumber(shares)} compartilhamentos` : '',
    ].filter(Boolean);
    const times = timesFor(day);
    return {
      id: item.id,
      day,
      funnel,
      format: item.type,
      tone: (index % 6) + 1,
      title: titleFrom(item.caption, item.timestamp),
      originalDate: new Date(item.timestamp).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', ''),
      reach,
      retention: item.avgWatchMs ? `${Math.round(item.avgWatchMs / 1000)}s` : undefined,
      saves,
      shares,
      dms: undefined,
      comments: item.comments,
      engagement: reach ? `${((engagementBase / reach) * 100).toFixed(1).replace('.', ',')}%` : undefined,
      leads: null,
      sources: {},
      score,
      tags: tags.slice(0, 2),
      why: `${reasons.join(', ')}.`,
      caption: item.caption.slice(0, 600),
      time: times[index % Math.max(1, times.length)] || '12:00',
      permalink: item.permalink,
      thumbnail: item.thumbnail,
    };
  }));
}
