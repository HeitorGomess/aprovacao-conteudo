// Agendar posts ↔ Instagram (API with Instagram Login or the unified Facebook login).
// POST { action, workspaceId, ... } with the user's Supabase session (Authorization: Bearer <jwt>).
//   status      → whether the Instagram app secrets are configured on the server
//   start       → returns the Instagram authorization URL (admins/programadores of the workspace)
//   disconnect  → removes the account and its token from the workspace
//   insights    → profile, media insights, account totals, daily series, follower demographics and best times
//   publish     → publishes JPEG images already uploaded to the post-images bucket (1 = photo, 2–10 = carousel)
// Deployed with verify_jwt = false and authorized in code (works with the new publishable keys).
import {
  IgError,
  SCOPES,
  adminClient,
  allowedOrigins,
  appConfig,
  fetchProfile,
  getFreshToken,
  igApi,
  igFetch,
  unifiedConfig,
  type IgApi,
  isAllowedReturnUrl,
  json,
} from '../_shared/instagram.ts';

const TIMEZONE_OFFSET_HOURS = -3; // America/Sao_Paulo (no daylight saving since 2019)
const CACHE_MINUTES = 30;
const WEEKDAYS = 7;

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': allowedOrigins().includes(origin) ? origin : allowedOrigins()[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

type Role = 'administrador' | 'programador' | 'revisor' | 'system';

async function roleFor(admin: ReturnType<typeof adminClient>, userId: string, workspaceId: string): Promise<Role | null> {
  const { data: systemAdmin, error: adminError } = await admin.from('panel_admins').select('user_id').eq('user_id', userId).maybeSingle();
  if (adminError) throw new IgError(`Não foi possível conferir o acesso (${adminError.message}).`, 500);
  if (systemAdmin) return 'system';
  const { data: member, error: memberError } = await admin.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle();
  if (memberError) throw new IgError(`Não foi possível conferir o acesso (${memberError.message}).`, 500);
  return (member?.role as Role) || null;
}

type MediaType = 'reels' | 'carrossel' | 'post';
type MediaItem = {
  id: string;
  caption: string;
  type: MediaType;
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
};

function metricValue(item: Record<string, unknown>): number {
  const values = item.values as Array<{ value: unknown }> | undefined;
  const total = item.total_value as { value?: unknown } | undefined;
  const value = values?.[0]?.value ?? total?.value;
  return typeof value === 'number' ? value : 0;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }));
  return results;
}

async function loadMedia(api: IgApi, token: string, warnings: string[]): Promise<MediaItem[]> {
  const fields = 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count';
  const raw: Array<Record<string, unknown>> = [];
  let url: string | null = `${api.base}/${api.node}/media?fields=${fields}&limit=50&access_token=${encodeURIComponent(token)}`;
  for (let page = 0; url && page < 2; page += 1) {
    const body: { data?: Array<Record<string, unknown>>; paging?: { next?: string } } = await igFetch(url);
    raw.push(...(body.data || []));
    url = body.paging?.next || null;
  }

  let insightFailures = 0;
  const items = await mapLimit(raw.slice(0, 80), 8, async (media): Promise<MediaItem> => {
    const isReels = media.media_product_type === 'REELS' || media.media_type === 'VIDEO';
    const type: MediaType = isReels ? 'reels' : media.media_type === 'CAROUSEL_ALBUM' ? 'carrossel' : 'post';
    const metrics: Record<string, number> = {};
    const attempts = [
      isReels
        ? 'reach,saved,shares,likes,comments,total_interactions,views,ig_reels_avg_watch_time'
        : 'reach,saved,shares,likes,comments,total_interactions,views',
      'reach,saved,shares,likes,comments',
    ];
    for (const metric of attempts) {
      try {
        const body: { data?: Array<Record<string, unknown>> } = await igFetch(`${api.base}/${media.id}/insights?metric=${metric}&access_token=${encodeURIComponent(token)}`);
        for (const item of body.data || []) metrics[String(item.name)] = metricValue(item);
        break;
      } catch {
        if (metric === attempts[attempts.length - 1]) insightFailures += 1;
      }
    }
    const has = (name: string) => (name in metrics ? metrics[name] : null);
    return {
      id: String(media.id),
      caption: String(media.caption || ''),
      type,
      permalink: String(media.permalink || ''),
      thumbnail: String(media.thumbnail_url || media.media_url || ''),
      timestamp: String(media.timestamp || ''),
      likes: Number(media.like_count || 0),
      comments: Number(media.comments_count || 0),
      reach: has('reach'),
      saves: has('saved'),
      shares: has('shares'),
      views: has('views'),
      interactions: has('total_interactions'),
      avgWatchMs: has('ig_reels_avg_watch_time'),
    };
  });
  if (insightFailures) warnings.push(`O Instagram não liberou os insights de ${insightFailures} publicação(ões) (posts muito antigos ou de antes da conta virar profissional).`);
  return items;
}

/** Converts a UTC timestamp to the São Paulo weekday (0 = Sunday) and hour. */
function localSlot(timestampMs: number): [number, number] {
  const local = new Date(timestampMs + TIMEZONE_OFFSET_HOURS * 3600 * 1000);
  return [local.getUTCDay(), local.getUTCHours()];
}

function emptyGrid(): number[][] {
  return Array.from({ length: WEEKDAYS }, () => new Array(24).fill(0));
}

async function audienceHeatmap(api: IgApi, token: string, media: MediaItem[], warnings: string[]): Promise<{ grid: number[][]; source: string }> {
  // 1) Seguidores online por hora (últimos 30 dias). Requer 100+ seguidores.
  try {
    const body: { data?: Array<{ values?: Array<{ value?: Record<string, number>; end_time?: string }> }> } = await igFetch(
      `${api.base}/${api.node}/insights?metric=online_followers&period=lifetime&access_token=${encodeURIComponent(token)}`,
    );
    const grid = emptyGrid();
    const counts = emptyGrid();
    for (const day of body.data?.[0]?.values || []) {
      if (!day.value || !day.end_time) continue;
      const dayStart = new Date(day.end_time).getTime() - 24 * 3600 * 1000;
      for (const [hour, followers] of Object.entries(day.value)) {
        const [weekday, localHour] = localSlot(dayStart + Number(hour) * 3600 * 1000);
        grid[weekday][localHour] += Number(followers) || 0;
        counts[weekday][localHour] += 1;
      }
    }
    const filled = grid.map((row, weekday) => row.map((value, hour) => (counts[weekday][hour] ? value / counts[weekday][hour] : 0)));
    if (filled.some((row) => row.some((value) => value > 0))) return { grid: filled, source: 'online_followers' };
  } catch (error) {
    warnings.push(`Seguidores online indisponíveis (${error instanceof Error ? error.message : 'erro'}). O Instagram só libera esse dado para contas com 100+ seguidores; usamos o engajamento dos seus posts.`);
  }

  // 2) Engajamento dos próprios posts por dia e horário de publicação.
  const grid = emptyGrid();
  let used = 0;
  for (const item of media) {
    if (!item.timestamp) continue;
    const engagement = item.interactions ?? item.likes + item.comments;
    const rate = item.reach ? engagement / item.reach : engagement;
    const [weekday, hour] = localSlot(new Date(item.timestamp).getTime());
    for (const offset of [-1, 0, 1]) {
      const spread = (hour + offset + 24) % 24;
      grid[weekday][spread] += offset === 0 ? rate : rate * 0.5;
    }
    used += 1;
  }
  if (used >= 8) return { grid, source: 'engagement' };
  warnings.push('Ainda há poucos dados para calcular os melhores horários do perfil; usamos horários de referência até o perfil ter mais publicações.');
  const fallback = emptyGrid();
  fallback.forEach((row) => { [12, 18, 19, 20].forEach((hour, index) => { row[hour] = [0.8, 0.9, 1, 0.85][index]; }); });
  return { grid: fallback, source: 'default' };
}

function normalize(grid: number[][]): number[][] {
  const max = Math.max(...grid.flat(), 0);
  return grid.map((row) => row.map((value) => (max ? Math.round((value / max) * 100) / 100 : 0)));
}

function bestTimes(grid: number[][]): string[][] {
  return grid.map((row) => {
    const picked: number[] = [];
    const order = row.map((value, hour) => ({ value, hour })).filter(({ hour }) => hour >= 7 && hour <= 22).sort((a, b) => b.value - a.value);
    for (const { hour } of order) {
      if (picked.every((other) => Math.abs(other - hour) >= 2)) picked.push(hour);
      if (picked.length === 3) break;
    }
    return picked.sort((a, b) => a - b).map((hour) => `${String(hour).padStart(2, '0')}:00`);
  });
}

const ACCOUNT_METRICS = ['reach', 'views', 'profile_views', 'website_clicks', 'accounts_engaged', 'total_interactions', 'likes', 'comments', 'saves', 'shares'];

async function accountTotals(api: IgApi, token: string, since: number, until: number): Promise<Record<string, number>> {
  const totals: Record<string, number> = {};
  const read = async (metrics: string) => {
    const body: { data?: Array<Record<string, unknown>> } = await igFetch(
      `${api.base}/${api.node}/insights?metric=${metrics}&period=day&metric_type=total_value&since=${since}&until=${until}&access_token=${encodeURIComponent(token)}`,
    );
    for (const item of body.data || []) totals[String(item.name)] = metricValue(item);
  };
  try {
    await read(ACCOUNT_METRICS.join(','));
  } catch {
    await Promise.allSettled(ACCOUNT_METRICS.map((metric) => read(metric)));
  }
  return totals;
}

type DailyPoint = { date: string; value: number };

/** Daily series (one point per day, São Paulo date) for metrics that still answer with period=day time series. */
async function dailySeries(api: IgApi, token: string, metric: string, since: number, until: number): Promise<DailyPoint[]> {
  const body: { data?: Array<{ values?: Array<{ value?: unknown; end_time?: string }> }> } = await igFetch(
    `${api.base}/${api.node}/insights?metric=${metric}&period=day&since=${since}&until=${until}&access_token=${encodeURIComponent(token)}`,
  );
  return (body.data?.[0]?.values || [])
    .filter((point) => point.end_time && typeof point.value === 'number')
    .map((point) => {
      const local = new Date(new Date(point.end_time as string).getTime() + TIMEZONE_OFFSET_HOURS * 3600 * 1000 - 3600 * 1000);
      return { date: local.toISOString().slice(0, 10), value: point.value as number };
    });
}

type Demographic = { label: string; value: number };
const DEMOGRAPHIC_BREAKDOWNS = ['age', 'gender', 'city', 'country'] as const;

/** Followers by age, gender, city and country (Instagram only answers for accounts with 100+ followers). */
async function followerDemographics(api: IgApi, token: string, warnings: string[]): Promise<Record<string, Demographic[]>> {
  const result: Record<string, Demographic[]> = {};
  const read = async (breakdown: string, timeframe: string) => {
    const body: { data?: Array<{ total_value?: { breakdowns?: Array<{ results?: Array<{ dimension_values?: string[]; value?: number }> }> } }> } = await igFetch(
      `${api.base}/${api.node}/insights?metric=follower_demographics&period=lifetime&metric_type=total_value&breakdown=${breakdown}${timeframe}&access_token=${encodeURIComponent(token)}`,
    );
    return (body.data?.[0]?.total_value?.breakdowns?.[0]?.results || [])
      .map((item) => ({ label: String(item.dimension_values?.[0] || ''), value: Number(item.value || 0) }))
      .filter((item) => item.label && item.value > 0)
      .sort((a, b) => b.value - a.value);
  };
  let failed = 0;
  await Promise.all(DEMOGRAPHIC_BREAKDOWNS.map(async (breakdown) => {
    try {
      result[breakdown] = await read(breakdown, '');
    } catch {
      try { result[breakdown] = await read(breakdown, '&timeframe=this_month'); } catch { failed += 1; }
    }
  }));
  if (failed === DEMOGRAPHIC_BREAKDOWNS.length) warnings.push('O Instagram não liberou o perfil do público (idade, gênero e cidades). Esse dado só aparece para contas com 100+ seguidores.');
  return result;
}

async function buildInsights(admin: ReturnType<typeof adminClient>, workspaceId: string) {
  const token = await getFreshToken(admin, workspaceId);
  const { data: row } = await admin.from('instagram_accounts').select('ig_user_id, api_host').eq('workspace_id', workspaceId).maybeSingle();
  const api = igApi(row?.api_host, row?.ig_user_id || '');
  const warnings: string[] = [];
  const profile = await fetchProfile(token, api);
  await admin.from('instagram_accounts').update({
    username: profile.username,
    name: profile.name || null,
    profile_picture_url: profile.profile_picture_url || null,
    followers_count: profile.followers_count ?? null,
    media_count: profile.media_count ?? null,
    updated_at: new Date().toISOString(),
  }).eq('workspace_id', workspaceId);

  const media = await loadMedia(api, token, warnings);
  const heat = await audienceHeatmap(api, token, media, warnings);
  const grid = normalize(heat.grid);
  const now = Math.floor(Date.now() / 1000);
  const day = 24 * 3600;
  const [current, previous] = await Promise.all([
    accountTotals(api, token, now - 30 * day, now),
    accountTotals(api, token, now - 60 * day, now - 30 * day),
  ]);
  if (!Object.keys(current).length) warnings.push('O Instagram não devolveu as métricas da conta para os últimos 30 dias.');

  const [reachDaily, followersDaily, demographics] = await Promise.all([
    dailySeries(api, token, 'reach', now - 30 * day, now).catch(() => [] as DailyPoint[]),
    dailySeries(api, token, 'follower_count', now - 30 * day, now).catch(() => [] as DailyPoint[]),
    followerDemographics(api, token, warnings),
  ]);

  return {
    fetchedAt: new Date().toISOString(),
    profile: {
      username: profile.username,
      name: profile.name || '',
      accountType: profile.account_type || '',
      profilePictureUrl: profile.profile_picture_url || '',
      followers: profile.followers_count ?? null,
      mediaCount: profile.media_count ?? null,
    },
    bestTimesSource: heat.source,
    heatmap: grid,
    bestTimes: bestTimes(grid),
    account: { current, previous },
    media,
    daily: { reach: reachDaily, followers: followersDaily },
    demographics,
    warnings,
  };
}

const POST_IMAGES_BUCKET = 'post-images';
const CAPTION_LIMIT = 2200;

async function igPost<T = Record<string, unknown>>(url: string, params: Record<string, string>): Promise<T> {
  return igFetch<T>(url, { method: 'POST', body: new URLSearchParams(params) });
}

/** Waits until Instagram finishes processing a media container (images usually take a few seconds). */
async function waitForContainer(api: IgApi, token: string, containerId: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const body = await igFetch<{ status_code?: string; status?: string }>(
      `${api.base}/${containerId}?fields=status_code,status&access_token=${encodeURIComponent(token)}`,
    );
    if (body.status_code === 'FINISHED' || body.status_code === 'PUBLISHED') return;
    if (body.status_code === 'ERROR' || body.status_code === 'EXPIRED') {
      throw new IgError(`O Instagram recusou a imagem (${body.status || body.status_code}). Use imagens JPG entre 4:5 e 1,91:1.`, 422);
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new IgError('O Instagram demorou demais para processar as imagens. Tente de novo em instantes.', 504);
}

async function publishImages(admin: ReturnType<typeof adminClient>, workspaceId: string, imagePaths: string[], caption: string) {
  const token = await getFreshToken(admin, workspaceId);
  const { data: row } = await admin.from('instagram_accounts').select('ig_user_id, api_host').eq('workspace_id', workspaceId).maybeSingle();
  const api = igApi(row?.api_host, row?.ig_user_id || '');
  const node = row?.ig_user_id || api.node;

  const { data: signed, error } = await admin.storage.from(POST_IMAGES_BUCKET).createSignedUrls(imagePaths, 60 * 60);
  if (error) throw new IgError(`Não foi possível preparar as imagens (${error.message}).`, 500);
  const urls = (signed || []).map((item) => item.signedUrl).filter(Boolean) as string[];
  if (urls.length !== imagePaths.length) throw new IgError('Alguma imagem do conteúdo não foi encontrada.', 404);

  let creationId: string;
  if (urls.length === 1) {
    const container = await igPost<{ id: string }>(`${api.base}/${node}/media`, { image_url: urls[0], caption, access_token: token });
    creationId = container.id;
  } else {
    const children: string[] = [];
    for (const url of urls) {
      const child = await igPost<{ id: string }>(`${api.base}/${node}/media`, { image_url: url, is_carousel_item: 'true', access_token: token });
      children.push(child.id);
    }
    for (const child of children) await waitForContainer(api, token, child);
    const container = await igPost<{ id: string }>(`${api.base}/${node}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption, access_token: token });
    creationId = container.id;
  }
  await waitForContainer(api, token, creationId);
  const published = await igPost<{ id: string }>(`${api.base}/${node}/media_publish`, { creation_id: creationId, access_token: token });
  let permalink = '';
  try {
    const media = await igFetch<{ permalink?: string }>(`${api.base}/${published.id}?fields=permalink&access_token=${encodeURIComponent(token)}`);
    permalink = media.permalink || '';
  } catch { /* the post is live even without the link */ }

  // As cópias em JPG só existiam para o Instagram buscar; os resultados passam a incluir o post novo.
  await admin.storage.from(POST_IMAGES_BUCKET).remove(imagePaths).catch(() => undefined);
  await admin.from('instagram_cache').delete().eq('workspace_id', workspaceId);
  return { mediaId: published.id, permalink, publishedAt: new Date().toISOString() };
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
    const config = appConfig();
    const unified = unifiedConfig();
    if (action === 'status') return json({ configured: config.configured || unified.configured, mode: unified.configured ? 'unified' : 'instagram' }, 200, cors);

    const workspaceId = String(body.workspaceId || '');
    if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) throw new IgError('Empresa inválida.');
    const role = await roleFor(admin, user.id, workspaceId);
    if (!role) throw new IgError('Você não tem acesso a esta empresa.', 403);
    const canManage = role === 'administrador' || role === 'programador' || role === 'system';

    if (action === 'start') {
      if (!canManage) throw new IgError('Somente administradores e programadores conectam o Instagram.', 403);
      if (!config.configured && !unified.configured) throw new IgError('O app da Meta ainda não foi configurado no servidor.', 503);
      const returnUrl = String(body.returnUrl || '');
      if (!isAllowedReturnUrl(returnUrl)) throw new IgError('Endereço de retorno não permitido.');
      const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      await admin.from('instagram_oauth_states').delete().lt('created_at', new Date(Date.now() - 60 * 60 * 1000).toISOString());
      const { error } = await admin.from('instagram_oauth_states').insert({ state, workspace_id: workspaceId, user_id: user.id, return_url: returnUrl });
      if (error) throw error;
      if (unified.configured) {
        // Só tamanhos (nunca valores): ID do app tem 15-16 dígitos; 32 caracteres é a chave secreta colada no lugar errado.
        console.log('instagram start unified', JSON.stringify({ appIdLength: (Deno.env.get('FACEBOOK_APP_ID') || '').length, configIdLength: unified.configId.length }));
        // Login unificado: Login do Facebook para Empresas com a configuração que inclui a conta do Instagram.
        const url = new URL(`https://www.facebook.com/${(Deno.env.get('FACEBOOK_GRAPH_VERSION') || 'v24.0')}/dialog/oauth`);
        url.searchParams.set('client_id', unified.appId);
        url.searchParams.set('redirect_uri', unified.redirectUri);
        url.searchParams.set('config_id', unified.configId);
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('override_default_response_type', 'true');
        url.searchParams.set('state', state);
        return json({ url: url.toString() }, 200, cors);
      }
      const url = new URL('https://www.instagram.com/oauth/authorize');
      url.searchParams.set('client_id', config.appId);
      url.searchParams.set('redirect_uri', config.redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', SCOPES.join(','));
      url.searchParams.set('state', state);
      url.searchParams.set('force_reauth', 'true');
      return json({ url: url.toString() }, 200, cors);
    }

    if (action === 'disconnect') {
      if (!canManage) throw new IgError('Somente administradores e programadores desconectam o Instagram.', 403);
      const { error } = await admin.from('instagram_accounts').delete().eq('workspace_id', workspaceId);
      if (error) throw error;
      return json({ ok: true }, 200, cors);
    }

    if (action === 'insights') {
      const { data: cached } = await admin.from('instagram_cache').select('payload, fetched_at').eq('workspace_id', workspaceId).maybeSingle();
      const age = cached ? Date.now() - new Date(cached.fetched_at).getTime() : Infinity;
      const force = Boolean(body.force) && age > 5 * 60 * 1000;
      if (cached && age < CACHE_MINUTES * 60 * 1000 && !force) return json(cached.payload, 200, cors);
      const payload = await buildInsights(admin, workspaceId);
      await admin.from('instagram_cache').upsert({ workspace_id: workspaceId, payload, fetched_at: payload.fetchedAt });
      return json(payload, 200, cors);
    }

    if (action === 'publish') {
      if (!canManage) throw new IgError('Somente administradores e programadores publicam no Instagram.', 403);
      const imagePaths: string[] = Array.isArray(body.imagePaths) ? body.imagePaths.map(String) : [];
      const pathPattern = new RegExp(`^${workspaceId}/[0-9a-f-]{36}\\.jpg$`, 'i');
      if (!imagePaths.length) throw new IgError('O conteúdo não tem imagem para publicar.');
      if (imagePaths.length > 10) throw new IgError('O Instagram aceita no máximo 10 imagens por carrossel.');
      if (!imagePaths.every((path) => pathPattern.test(path))) throw new IgError('Imagem inválida.');
      const caption = String(body.caption || '');
      if (caption.length > CAPTION_LIMIT) throw new IgError(`A legenda passa de ${CAPTION_LIMIT} caracteres, o limite do Instagram.`);
      console.log('instagram publish', JSON.stringify({ workspaceId, images: imagePaths.length }));
      return json(await publishImages(admin, workspaceId, imagePaths, caption), 200, cors);
    }

    throw new IgError('Ação desconhecida.');
  } catch (error) {
    const status = error instanceof IgError ? error.status : 500;
    const message = error instanceof Error ? error.message : 'Erro inesperado.';
    if (status >= 500) console.error('instagram', message);
    return json({ error: message }, status >= 400 && status < 600 ? status : 500, cors);
  }
});
