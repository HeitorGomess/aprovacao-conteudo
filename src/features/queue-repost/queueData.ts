import type { FunnelStage } from '../content-approval/types';

/**
 * Sample data for the Queue Repost test. Nothing here comes from Instagram yet:
 * once the Meta integration exists, these shapes are what the sync should fill.
 */

export type RepostFormat = 'carrossel' | 'reels' | 'post';
export type LeadSource = 'dm' | 'wa' | 'bio' | 'ads';

export const FORMAT_LABELS: Record<RepostFormat, string> = { carrossel: 'Carrossel', reels: 'Reels', post: 'Post' };
export const SOURCE_LABELS: Record<LeadSource, string> = { dm: 'DM', wa: 'WhatsApp', bio: 'Link da bio', ads: 'Anúncio' };

export interface RepostSuggestion {
  id: string;
  /** Days from today: -1 yesterday, 0 today, 1 tomorrow. */
  day: number;
  funnel: FunnelStage;
  format: RepostFormat;
  slides?: number;
  duration?: string;
  tone: number;
  title: string;
  originalDate: string;
  reach: number;
  retention?: string;
  saves: number;
  shares?: number;
  dms?: number;
  comments?: number;
  engagement?: string;
  /** null when no lead source (CRM, WhatsApp) is connected yet. */
  leads: number | null;
  sales?: number;
  sources: Partial<Record<LeadSource, number>>;
  score: number;
  tags: string[];
  why: string;
  caption: string;
  /** Slot chosen from the connected profile's best times. */
  time: string;
  /** Real posts: cover image and link to the original on Instagram. */
  thumbnail?: string;
  permalink?: string;
  /** Past suggestions already decided. */
  decided?: { state: 'publicado' | 'recusado'; at?: string; reason?: string };
}

export const SUGGESTIONS: RepostSuggestion[] = [
  { id: 's1', day: 0, funnel: 'meio', format: 'carrossel', slides: 7, tone: 1, title: '5 erros que travam seu atendimento no WhatsApp', originalDate: '14 mar 2025', reach: 18400, saves: 1120, shares: 342, engagement: '6,8%', leads: 7, sources: { dm: 4, wa: 2, bio: 1 }, score: 92, tags: ['Top 3% alcance', 'Atemporal'], why: 'não é publicado há 9 meses, 70% dos seguidores atuais chegaram depois dele e o tema voltou a aparecer nas DMs desta semana.', caption: 'Você ainda responde cliente com áudio de 3 minutos? Separei os 5 erros mais comuns, e o nº 4 é o que mais custa venda…', time: '18:40' },
  { id: 's2', day: 0, funnel: 'topo', format: 'reels', duration: '0:28', tone: 6, title: 'Responde ou não responde? O cliente que some', originalDate: '19 ago 2025', reach: 31200, retention: '52%', saves: 410, dms: 23, leads: 6, sources: { dm: 5, wa: 1 }, score: 89, tags: ['Viral', 'Alta retenção'], why: 'melhor retenção do perfil em 2025, e 40% dos seguidores atuais ainda não viram.', caption: 'O cliente sumiu depois do orçamento. Você manda mensagem ou espera? Comenta aqui.', time: '12:15' },
  { id: 's3', day: 0, funnel: 'fundo', format: 'reels', duration: '0:42', tone: 2, title: 'Bastidor: como montamos uma proposta em 20 minutos', originalDate: '03 jul 2025', reach: 2100, retention: '38%', saves: 64, dms: 11, leads: 4, sales: 1, sources: { dm: 3, wa: 1 }, score: 81, tags: ['Gerou venda', 'Alcance baixo'], why: 'pouco alcance, mas a maior taxa de conversão do perfil. Vale uma segunda chance com capa nova e um gancho mais forte nos 2 primeiros segundos.', caption: 'Quanto tempo você leva para mandar uma proposta? A gente leva 20 minutos. Te mostro o processo inteiro…', time: '20:30' },
  { id: 's4', day: 0, funnel: 'topo', format: 'post', tone: 3, title: 'A frase que eu uso para não dar desconto', originalDate: '21 jan 2025', reach: 9700, saves: 860, shares: 121, engagement: '5,1%', leads: 2, sources: { bio: 1, ads: 1 }, score: 76, tags: ['Alto salvamento'], why: 'salvamento 2,3× acima da média do perfil. Funciona bem no fim de ano, quando chegam mais pedidos de desconto.', caption: 'Cliente pediu desconto? Antes de responder, usa essa frase…', time: '09:30' },
  { id: 's5', day: 0, funnel: 'meio', format: 'carrossel', slides: 9, tone: 5, title: 'Passo a passo para organizar a agenda de clientes', originalDate: '27 mai 2025', reach: 10800, saves: 1040, shares: 96, engagement: '5,6%', leads: 3, sources: { dm: 2, bio: 1 }, score: 78, tags: ['Alto salvamento', 'Atemporal'], why: 'conteúdo denso que o público salva muito. Janeiro é quando todo mundo reorganiza a agenda.', caption: 'Sua agenda vive bagunçada? Esse é o método que eu uso há 2 anos, em 9 passos…', time: '15:00' },
  { id: 's6', day: 1, funnel: 'meio', format: 'carrossel', slides: 5, tone: 4, title: 'Checklist: o que perguntar antes de fechar um cliente', originalDate: '02 mai 2025', reach: 12300, saves: 940, shares: 210, engagement: '5,9%', leads: 5, sources: { dm: 2, wa: 2, bio: 1 }, score: 88, tags: ['Alto salvamento', 'Atemporal'], why: '2º post mais salvo do perfil e conversa com o pico de orçamentos de janeiro.', caption: 'Salva esse checklist antes da próxima reunião de venda…', time: '18:40' },
  { id: 's7', day: 1, funnel: 'topo', format: 'reels', duration: '0:19', tone: 1, title: 'POV: o cliente pede “só um orçamento rapidinho”', originalDate: '09 out 2025', reach: 44100, retention: '61%', saves: 380, dms: 9, leads: 1, sources: { dm: 1 }, score: 84, tags: ['Viral'], why: 'maior alcance do ano. Ótimo para trazer gente nova ao perfil.', caption: 'Todo mundo já ouviu essa. Marca quem precisa ver.', time: '12:15' },
  { id: 's8', day: 1, funnel: 'topo', format: 'post', tone: 5, title: 'Meu primeiro cliente pagou R$ 150', originalDate: '30 set 2024', reach: 22800, saves: 640, shares: 500, engagement: '7,2%', leads: 3, sources: { dm: 2, bio: 1 }, score: 79, tags: ['História', 'Muito compartilhado'], why: 'post mais compartilhado de 2024 e quase sem visualização dos seguidores novos.', caption: 'Meu primeiro cliente pagou R$ 150. Hoje eu cobro…', time: '09:30' },
  { id: 's9', day: 1, funnel: 'meio', format: 'carrossel', slides: 8, tone: 6, title: 'Ferramentas que eu uso no dia a dia', originalDate: '15 jun 2025', reach: 14900, saves: 1300, shares: 260, engagement: '6,1%', leads: 2, sources: { bio: 2 }, score: 77, tags: ['Alto salvamento'], why: 'recorde de salvamentos; posts de ferramentas sempre puxam visitas ao link da bio.', caption: 'As 8 ferramentas que fazem meu negócio rodar (a 5ª é de graça)…', time: '15:00' },
  { id: 's10', day: 1, funnel: 'fundo', format: 'reels', duration: '1:04', tone: 2, title: 'Como funciona a consultoria, passo a passo', originalDate: '18 abr 2025', reach: 3900, retention: '41%', saves: 120, dms: 15, leads: 5, sales: 2, sources: { dm: 3, wa: 2 }, score: 75, tags: ['Gerou venda'], why: '2 vendas atribuídas. Conteúdo explicativo para quem já está quase decidindo.', caption: 'Muita gente me pergunta como funciona. Aqui vai, do primeiro contato até o resultado…', time: '20:30' },
  { id: 's11', day: -1, funnel: 'meio', format: 'reels', duration: '0:35', tone: 2, title: 'Como precificar um serviço', originalDate: '11 fev 2025', reach: 15800, retention: '44%', saves: 520, dms: 14, leads: 5, sources: { dm: 3, wa: 2 }, score: 84, tags: [], why: '', caption: '', time: '09:12', decided: { state: 'publicado', at: 'ontem, 09:12' } },
  { id: 's12', day: -1, funnel: 'fundo', format: 'carrossel', slides: 6, tone: 1, title: '3 sinais de cliente pronto para comprar', originalDate: '08 abr 2025', reach: 11200, saves: 700, shares: 150, engagement: '5,4%', leads: 4, sources: { dm: 2, bio: 2 }, score: 83, tags: [], why: '', caption: '', time: '18:30', decided: { state: 'publicado', at: 'ontem, 18:30' } },
  { id: 's13', day: -1, funnel: 'topo', format: 'post', tone: 5, title: 'Promo Black Friday', originalDate: '25 nov 2025', reach: 7400, saves: 90, shares: 40, engagement: '3,2%', leads: 3, sources: { ads: 2, bio: 1 }, score: 61, tags: [], why: '', caption: '', time: '', decided: { state: 'recusado', reason: 'Tema vencido' } },
  { id: 's14', day: -1, funnel: 'topo', format: 'reels', duration: '0:22', tone: 6, title: 'Antes e depois de um projeto', originalDate: '14 jul 2025', reach: 7300, retention: '47%', saves: 150, dms: 3, leads: 1, sources: { dm: 1 }, score: 72, tags: [], why: '', caption: '', time: '12:15', decided: { state: 'publicado', at: 'ontem, 12:15' } },
  { id: 's15', day: -1, funnel: 'meio', format: 'carrossel', slides: 7, tone: 5, title: 'O erro de cobrar por hora', originalDate: '03 set 2025', reach: 9400, saves: 610, shares: 140, engagement: '5,8%', leads: 2, sources: { dm: 1, bio: 1 }, score: 80, tags: [], why: '', caption: '', time: '15:00', decided: { state: 'publicado', at: 'ontem, 15:00' } },
];

export interface MetricSet { alc: number; eng: number; sav: number; shr: number; seg: number; vis: number; lead: number }

export interface RepostResult {
  id: string;
  title: string;
  format: RepostFormat;
  funnel: FunnelStage;
  tone: number;
  date: string;
  before: MetricSet;
  after: MetricSet;
}

export const REPOST_RESULTS: RepostResult[] = [
  { id: 'r1', title: 'Como precificar um serviço', format: 'reels', funnel: 'meio', tone: 2, date: '11 dez', before: { alc: 15800, eng: 4.9, sav: 520, shr: 210, seg: 84, vis: 610, lead: 5 }, after: { alc: 21300, eng: 5.6, sav: 690, shr: 288, seg: 131, vis: 890, lead: 6 } },
  { id: 'r2', title: '3 sinais de cliente pronto para comprar', format: 'carrossel', funnel: 'fundo', tone: 1, date: '11 dez', before: { alc: 11200, eng: 5.4, sav: 700, shr: 150, seg: 40, vis: 420, lead: 4 }, after: { alc: 9800, eng: 5.1, sav: 610, shr: 122, seg: 36, vis: 390, lead: 3 } },
  { id: 'r3', title: 'O erro de cobrar por hora', format: 'carrossel', funnel: 'meio', tone: 5, date: '08 dez', before: { alc: 9400, eng: 5.8, sav: 610, shr: 140, seg: 52, vis: 380, lead: 2 }, after: { alc: 12900, eng: 6.4, sav: 820, shr: 205, seg: 77, vis: 560, lead: 5 } },
  { id: 'r4', title: 'Antes e depois de um projeto', format: 'reels', funnel: 'topo', tone: 6, date: '05 dez', before: { alc: 7300, eng: 4.1, sav: 150, shr: 60, seg: 22, vis: 190, lead: 1 }, after: { alc: 4200, eng: 3.6, sav: 90, shr: 31, seg: 9, vis: 120, lead: 1 } },
  { id: 'r5', title: 'Quanto custa abrir uma empresa', format: 'post', funnel: 'topo', tone: 3, date: '02 dez', before: { alc: 16100, eng: 6.2, sav: 980, shr: 410, seg: 120, vis: 700, lead: 3 }, after: { alc: 24800, eng: 7.0, sav: 1340, shr: 620, seg: 205, vis: 1110, lead: 4 } },
  { id: 'r6', title: 'Roteiro de reunião de 15 minutos', format: 'carrossel', funnel: 'fundo', tone: 4, date: '29 nov', before: { alc: 6900, eng: 5.0, sav: 430, shr: 70, seg: 18, vis: 260, lead: 3 }, after: { alc: 8700, eng: 5.5, sav: 560, shr: 96, seg: 29, vis: 340, lead: 6 } },
];

export const METRIC_LABELS: Array<[keyof MetricSet, string, string?]> = [
  ['alc', 'Alcance'], ['eng', 'Engajamento', '%'], ['sav', 'Salvamentos'], ['shr', 'Compartilhamentos'],
  ['seg', 'Novos seguidores'], ['vis', 'Visitas ao perfil'], ['lead', 'Leads'],
];

export const HEATMAP_HOURS = ['06h', '09h', '12h', '15h', '18h', '21h'];
export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** Audience activity (0–1) by hour row and weekday column (Dom..Sáb), as read from the connected profile. */
export const AUDIENCE_ACTIVITY: number[][] = HEATMAP_HOURS.map((_, row) => WEEKDAYS.map((__, col) => {
  const base = [0.14, 0.34, 0.72, 0.46, 0.96, 0.62][row];
  const weekend = col === 0 || col === 6 ? 0.8 : 1;
  return Math.round(base * weekend * (1 - ((row + col) % 3) * 0.07) * 100) / 100;
}));

/** The 3 best publishing slots for each weekday (Dom..Sáb), from the connected profile. */
export const BEST_TIMES: string[][] = [
  ['11:30', '18:00', '20:15'],
  ['12:15', '18:40', '20:30'],
  ['12:15', '18:40', '20:30'],
  ['12:00', '18:40', '21:00'],
  ['12:15', '18:30', '20:30'],
  ['12:15', '18:00', '19:45'],
  ['10:30', '17:30', '20:00'],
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
