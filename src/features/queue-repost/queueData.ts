import type { DailyPoint, InstagramInsights, InstagramMedia } from './instagramService';

/** Shared helpers of Agendar posts, plus the sample profile shown in demo mode. */

export type RepostFormat = 'carrossel' | 'reels' | 'post';

export const FORMAT_LABELS: Record<RepostFormat, string> = { carrossel: 'Carrossel', reels: 'Reels', post: 'Post' };
export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Reference publishing slots for each weekday (Dom..Sáb), used until the profile has its own data. */
export const BEST_TIMES: string[][] = [
  ['11:00', '18:00', '20:00'],
  ['12:00', '18:00', '20:00'],
  ['12:00', '18:00', '20:00'],
  ['12:00', '18:00', '21:00'],
  ['12:00', '18:00', '20:00'],
  ['12:00', '18:00', '19:00'],
  ['10:00', '17:00', '20:00'],
];

export function bestTimesFor(dateIso: string): string[] {
  return BEST_TIMES[new Date(`${dateIso}T12:00:00`).getDay()];
}

export function formatNumber(value: number): string {
  if (value >= 1000000) return `${(value / 1000000).toFixed(2).replace('.', ',')} mi`;
  if (value >= 10000) return `${(value / 1000).toFixed(1).replace('.', ',')} mil`;
  return Number.isInteger(value) ? value.toLocaleString('pt-BR') : String(value).replace('.', ',');
}

export function isoDateOffset(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/* ---------- Demonstração: um perfil de exemplo com todos os campos que o Instagram devolve ---------- */

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

const DEMO_CAPTIONS = [
  '5 erros que travam o crescimento do seu perfil',
  'Bastidores: como montamos o planejamento do mês',
  'Antes e depois do projeto da cliente',
  'Checklist para um post que vende',
  'O que ninguém te conta sobre engajamento',
  'Promoção de aniversário: só esta semana',
  'Tutorial rápido: legenda em 3 passos',
  'Depoimento de quem já usou',
  'Tendências de conteúdo para o próximo mês',
  'Pergunta da semana: qual é a sua maior dúvida?',
];

export function demoInsights(): InstagramInsights {
  const random = seeded(42);
  const now = Date.now();
  const day = 24 * 3600 * 1000;
  const media: InstagramMedia[] = Array.from({ length: 24 }, (_, index) => {
    const type: RepostFormat = (['reels', 'carrossel', 'post'] as const)[index % 3];
    const hour = [12, 18, 19, 20, 9, 21][index % 6];
    const posted = new Date(now - (index * 2.5 + 1) * day);
    posted.setHours(hour, index % 2 ? 30 : 0, 0, 0);
    const base = type === 'reels' ? 9000 : type === 'carrossel' ? 5200 : 3100;
    const reach = Math.round(base * (0.55 + random() * 0.9) * (hour >= 18 && hour <= 20 ? 1.25 : 0.9));
    const likes = Math.round(reach * (0.035 + random() * 0.03));
    const comments = Math.round(likes * (0.05 + random() * 0.08));
    const saves = Math.round(reach * (type === 'carrossel' ? 0.02 : 0.008) * (0.6 + random()));
    const shares = Math.round(reach * 0.006 * (0.5 + random()));
    return {
      id: `demo-media-${index}`,
      caption: DEMO_CAPTIONS[index % DEMO_CAPTIONS.length],
      type,
      permalink: '',
      thumbnail: '',
      timestamp: posted.toISOString(),
      likes,
      comments,
      reach,
      saves,
      shares,
      views: Math.round(reach * (type === 'reels' ? 1.9 : 1.4)),
      interactions: likes + comments + saves + shares,
      avgWatchMs: type === 'reels' ? Math.round(6000 + random() * 9000) : null,
    };
  });
  const heatmap = Array.from({ length: 7 }, (_, weekday) => Array.from({ length: 24 }, (__, hour) => {
    const curve = hour < 7 ? 0.05 : hour < 11 ? 0.35 : hour < 14 ? 0.7 : hour < 17 ? 0.5 : hour < 22 ? 0.95 : 0.4;
    const weekend = weekday === 0 || weekday === 6 ? 0.82 : 1;
    return Math.round(Math.min(1, curve * weekend * (0.88 + random() * 0.12)) * 100) / 100;
  }));
  const series = (base: number, spread: number): DailyPoint[] => Array.from({ length: 30 }, (_, index) => {
    const date = new Date(now - (29 - index) * day);
    return { date: date.toISOString().slice(0, 10), value: Math.round(base * (1 - spread / 2 + random() * spread) * (1 + index / 90)) };
  });
  return {
    fetchedAt: new Date().toISOString(),
    profile: { username: 'perfil.exemplo', name: 'Perfil de exemplo', accountType: 'BUSINESS', profilePictureUrl: '', followers: 18942, mediaCount: 412 },
    bestTimesSource: 'online_followers',
    heatmap,
    bestTimes: BEST_TIMES.map((times) => times.map((time) => time)),
    account: {
      current: { reach: 412000, views: 1240000, profile_views: 9870, website_clicks: 1320, accounts_engaged: 15400, total_interactions: 38200, likes: 29100, comments: 2140, saves: 4120, shares: 2840 },
      previous: { reach: 349000, views: 1025000, profile_views: 8650, website_clicks: 1180, accounts_engaged: 13100, total_interactions: 33900, likes: 26400, comments: 2230, saves: 3510, shares: 2310 },
    },
    media,
    daily: { reach: series(13500, 0.7), followers: series(22, 1.2) },
    demographics: {
      age: [{ label: '25-34', value: 7420 }, { label: '35-44', value: 5110 }, { label: '18-24', value: 3260 }, { label: '45-54', value: 2010 }, { label: '55-64', value: 780 }, { label: '65+', value: 240 }, { label: '13-17', value: 122 }],
      gender: [{ label: 'F', value: 12480 }, { label: 'M', value: 6120 }, { label: 'U', value: 342 }],
      city: [{ label: 'São Paulo, São Paulo', value: 4210 }, { label: 'Rio de Janeiro, Rio de Janeiro', value: 1830 }, { label: 'Belo Horizonte, Minas Gerais', value: 1120 }, { label: 'Curitiba, Paraná', value: 840 }, { label: 'Campinas, São Paulo', value: 610 }],
      country: [{ label: 'BR', value: 18110 }, { label: 'PT', value: 410 }, { label: 'US', value: 220 }],
    },
    warnings: [],
  };
}
