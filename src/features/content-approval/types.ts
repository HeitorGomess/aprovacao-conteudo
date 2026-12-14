export type ContentStatus = 'rascunho' | 'revisao' | 'ajustes' | 'aprovado' | 'reprovado';

/** Decisions a reviewer can register on a content in review. */
export type ReviewDecision = Extract<ContentStatus, 'aprovado' | 'ajustes' | 'reprovado'>;

export type FunnelStage = 'topo' | 'meio' | 'fundo';

export const STATUS_LABELS: Record<ContentStatus, string> = {
  rascunho: 'Rascunho',
  revisao: 'Em revisão',
  ajustes: 'Ajustes',
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
};

export const STATUSES = Object.keys(STATUS_LABELS) as ContentStatus[];

export const REVIEW_DECISION_LABELS: Record<ReviewDecision, string> = {
  aprovado: 'Aprovado',
  ajustes: 'Alterações solicitadas',
  reprovado: 'Reprovado',
};

export const FUNNEL_STAGES: Array<{ value: FunnelStage; label: string; short: string; hint: string }> = [
  { value: 'topo', label: 'Topo de funil', short: 'Topo', hint: 'Atrair e gerar alcance' },
  { value: 'meio', label: 'Meio de funil', short: 'Meio', hint: 'Educar e gerar consideração' },
  { value: 'fundo', label: 'Fundo de funil', short: 'Fundo', hint: 'Converter e gerar contato' },
];

export function getFunnelStageLabel(stage: FunnelStage | undefined | null): string {
  return FUNNEL_STAGES.find((item) => item.value === stage)?.label || '';
}

export function isReviewDecision(status: ContentStatus): status is ReviewDecision {
  return status === 'aprovado' || status === 'ajustes' || status === 'reprovado';
}

export interface StatusChange {
  status: ContentStatus;
  at: string;
  author?: string;
  authorEmail?: string;
  /** Set when a reviewer undid a decision: the status that was undone. */
  undoneStatus?: ReviewDecision;
}

export interface ReviewComment {
  at: string;
  author: string;
  authorEmail?: string;
  comment: string;
  decision: ReviewDecision;
}

export interface Content {
  id: string;
  title: string;
  date: string;
  channel: string;
  format: string;
  link: string;
  caption: string;
  note: string;
  status: ContentStatus;
  funnelStage?: FunnelStage;
  coverData: string;
  additionalImages?: string[];
  history: StatusChange[];
  reviewComments?: ReviewComment[];
  /** "HH:mm" chosen in Agendar posts; the day is the content's own date. */
  scheduledTime?: string;
  /** Set when the content was published to Instagram from Agendar posts. */
  publishedAt?: string;
  instagramPermalink?: string;
  updatedAt: string;
}

export type ContentFormData = Omit<Content, 'id' | 'history' | 'updatedAt' | 'scheduledTime' | 'publishedAt' | 'instagramPermalink'>;

export const MAX_CONTENT_IMAGES = 20;

export function getContentImages(content: Pick<Content, 'coverData' | 'additionalImages'>): string[] {
  return [content.coverData, ...(content.additionalImages || [])].filter(Boolean);
}
