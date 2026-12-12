import { useEffect, useMemo, useState, type ReactNode } from 'react';
import FunnelBadge from './FunnelBadge';
import { getHomeHref } from './BrandLockup';
import { FUNNEL_STAGES, type Content, type FunnelStage } from '../features/content-approval/types';
import { getChannelLabel } from '../features/content-approval/contentLabels';
import {
  AUDIENCE_ACTIVITY,
  BEST_TIMES,
  FORMAT_LABELS,
  HEATMAP_HOURS,
  METRIC_LABELS,
  REPOST_RESULTS,
  SOURCE_LABELS,
  SUGGESTIONS,
  WEEKDAYS,
  bestTimesFor,
  formatNumber,
  isoDateOffset,
  type LeadSource,
  type RepostFormat,
  type RepostSuggestion,
} from '../features/queue-repost/queueData';
import {
  buildSuggestions,
  disconnectInstagram,
  getInstagramAccount,
  getInstagramInsights,
  isInstagramConfigured,
  startInstagramConnect,
  type InstagramAccount,
  type InstagramInsights,
} from '../features/queue-repost/instagramService';

type QueueTab = 'fila' | 'programar' | 'resultados' | 'agenda' | 'regras' | 'conexoes';
type Decision = { state: 'agendado' | 'publicado' | 'recusado'; at?: string; reason?: string };
type Edit = { caption: string; time: string };
type Rules = { mix: Record<FunnelStage, number>; restDays: number; leadWeight: number; formats: RepostFormat[]; blocked: string[] };
type Connection = { connected: boolean; handle: string };
type ModalState = { kind: 'approve' | 'edit' | 'reject'; id: string } | null;
type Toast = { message: string; undo?: () => void } | null;

const TABS: Array<[QueueTab, string]> = [
  ['fila', 'Fila do dia'],
  ['programar', 'Programar planejados'],
  ['resultados', 'Resultados'],
  ['agenda', 'Agenda e publicados'],
  ['regras', 'Regras'],
  ['conexoes', 'Conexões'],
];
const DEFAULT_RULES: Rules = {
  mix: { topo: 2, meio: 2, fundo: 1 },
  restDays: 90,
  leadWeight: 40,
  formats: ['carrossel', 'reels', 'post'],
  blocked: ['promoção', 'black friday', 'vagas abertas', 'agenda do mês'],
};
const REJECT_REASONS = ['Tema vencido', 'Não gosto desse post', 'Agora não (volta em 30 dias)', 'Legenda ou capa ruim', 'Muito parecido com algo recente'];
const DAY_NAMES = ['Ontem', 'Hoje', 'Amanhã'];
const REAL_HEATMAP_HOURS = Array.from({ length: 16 }, (_, index) => `${String(index + 7).padStart(2, '0')}h`);

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } as T : fallback;
  } catch {
    return fallback;
  }
}

function useStored<T>(key: string, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readStored(key, fallback));
  useEffect(() => setValue(readStored(key, fallback)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const update = (next: T) => {
    setValue(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage unavailable: keep in memory */ }
  };
  return [value, update];
}

function percentChange(before: number, after: number): number {
  return Math.round((after / before - 1) * 100);
}

function Delta({ before, after, large = false }: { before: number; after: number; large?: boolean }) {
  const change = percentChange(before, after);
  return (
    <span className={`qr-delta ${change >= 0 ? 'qr-up' : 'qr-down'} ${large ? 'qr-delta-large' : ''}`}>
      {change >= 0 ? '▲ +' : '▼ '}{change}%
    </span>
  );
}

function Thumb({ item, small = false }: { item: { tone: number; format: RepostFormat; slides?: number; duration?: string; originalDate?: string; thumbnail?: string }; small?: boolean }) {
  const image = item.thumbnail ? <img alt="" className="qr-thumb-img" loading="lazy" referrerPolicy="no-referrer" src={item.thumbnail} /> : null;
  if (small) return <span className={`qr-mini qr-tone-${item.tone}`} aria-hidden="true">{image}</span>;
  return (
    <div className={`qr-thumb qr-tone-${item.tone}`} aria-hidden="true">
      {image}
      <span className="qr-thumb-format">{FORMAT_LABELS[item.format]}</span>
      {item.format === 'carrossel' && item.slides && <span className="qr-thumb-pos">1/{item.slides}</span>}
      {item.format === 'reels' && <span className="qr-thumb-play">▶</span>}
      {item.duration && <span className="qr-thumb-dur">{item.duration}</span>}
      {item.originalDate && <span className="qr-thumb-date">Original: {item.originalDate}</span>}
    </div>
  );
}

function Track({ value, max, tone = 'ink' }: { value: number; max: number; tone?: 'ink' | 'accent' | 'soft' | FunnelStage }) {
  const width = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return <span className={`qr-track qr-track-${tone}`}><i style={{ width: `${width}%` }} /></span>;
}

function StatCard({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: 'accent' | 'warn' | 'up' | 'down' }) {
  return (
    <div className={`qr-stat${tone ? ` qr-stat-${tone}` : ''}`}>
      <small>{label}</small>
      <b>{value}</b>
      {hint && <span className="qr-stat-hint">{hint}</span>}
    </div>
  );
}

interface QueueRepostProps {
  demoMode: boolean;
  workspaceId: string;
  workspaceName: string;
  contents: Content[];
  canEdit: boolean;
  onOpenPlanning: () => void;
}

export default function QueueRepost({ demoMode, workspaceId, workspaceName, contents, canEdit, onOpenPlanning }: QueueRepostProps) {
  const prefix = `queue-repost:${workspaceId}:`;
  const [tab, setTab] = useState<QueueTab>('fila');
  const [day, setDay] = useState(0);
  const [formatFilter, setFormatFilter] = useState<RepostFormat | ''>('');
  const [funnelFilter, setFunnelFilter] = useState<FunnelStage | ''>('');
  const [period, setPeriod] = useState(30);
  const [selectedResult, setSelectedResult] = useState(REPOST_RESULTS[0].id);
  const [decisions, setDecisions] = useStored<Record<string, Decision>>(`${prefix}decisions`, {});
  const [edits, setEdits] = useStored<Record<string, Edit>>(`${prefix}edits`, {});
  const [scheduled, setScheduled] = useStored<Record<string, { time: string }>>(`${prefix}scheduled`, {});
  const [rules, setRules] = useStored<Rules>(`${prefix}rules`, DEFAULT_RULES);
  const [demoConnection, setDemoConnection] = useStored<Connection>(`${prefix}connection`, { connected: true, handle: '@perfil.demo' });
  const real = !demoMode;
  const [igAccount, setIgAccount] = useState<InstagramAccount | null>(null);
  const [igInsights, setIgInsights] = useState<InstagramInsights | null>(null);
  const [igLoading, setIgLoading] = useState(real);
  const [igInsightsLoading, setIgInsightsLoading] = useState(false);
  const [igError, setIgError] = useState('');
  const [igBusy, setIgBusy] = useState(false);
  const [igConfigured, setIgConfigured] = useState<boolean | null>(null);
  const connection: Connection = real
    ? { connected: Boolean(igAccount), handle: igAccount ? `@${igAccount.username}` : '' }
    : demoConnection;
  const [modal, setModal] = useState<ModalState>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [newTheme, setNewTheme] = useState('');

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function loadInsights(force = false) {
    setIgInsightsLoading(true);
    setIgError('');
    try {
      setIgInsights(await getInstagramInsights(workspaceId, force));
    } catch (reason) {
      setIgError(reason instanceof Error ? reason.message : 'Não foi possível ler os dados do Instagram.');
    } finally {
      setIgInsightsLoading(false);
    }
  }

  useEffect(() => {
    if (!real) return undefined;
    let active = true;
    setIgLoading(true);
    setIgInsights(null);
    setIgError('');
    getInstagramAccount(workspaceId)
      .then((account) => {
        if (!active) return;
        setIgAccount(account);
        if (account) void loadInsights();
      })
      .catch((reason) => active && setIgError(reason instanceof Error ? reason.message : 'Não foi possível verificar a conexão.'))
      .finally(() => active && setIgLoading(false));
    isInstagramConfigured().then((value) => active && setIgConfigured(value)).catch(() => active && setIgConfigured(null));
    return () => { active = false; };
  }, [real, workspaceId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Back from Instagram's login: ?instagram=conectado|erro&instagram_msg=...
    const url = new URL(window.location.href);
    const status = url.searchParams.get('instagram');
    if (!status) return;
    const message = url.searchParams.get('instagram_msg');
    url.searchParams.delete('instagram');
    url.searchParams.delete('instagram_msg');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    if (status === 'conectado') {
      setToast({ message: 'Instagram conectado! Lendo os posts e os melhores horários do perfil…' });
      setTab('fila');
    } else {
      setToast({ message: message || 'Não foi possível conectar o Instagram.' });
      setTab('conexoes');
    }
  }, []);

  async function connectInstagram() {
    setIgBusy(true);
    setIgError('');
    try {
      await startInstagramConnect(workspaceId);
    } catch (reason) {
      setIgError(reason instanceof Error ? reason.message : 'Não foi possível iniciar a conexão.');
      setIgBusy(false);
    }
  }

  async function disconnect() {
    if (!real) { setDemoConnection({ connected: false, handle: '' }); return; }
    setIgBusy(true);
    try {
      await disconnectInstagram(workspaceId);
      setIgAccount(null);
      setIgInsights(null);
      setToast({ message: 'Instagram desconectado desta empresa.' });
    } catch (reason) {
      setIgError(reason instanceof Error ? reason.message : 'Não foi possível desconectar.');
    } finally {
      setIgBusy(false);
    }
  }

  useEffect(() => {
    if (!modal) return undefined;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setModal(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [modal]);

  const stateOf = (item: RepostSuggestion) => decisions[item.id]?.state ?? item.decided?.state;
  const captionOf = (item: RepostSuggestion) => edits[item.id]?.caption ?? item.caption;
  const timeOf = (item: RepostSuggestion) => edits[item.id]?.time ?? item.time;
  const dayLabel = (offset: number) => (offset === 0 ? 'Hoje' : offset === 1 ? 'Amanhã' : 'Ontem');

  const today = isoDateOffset(0);
  const plannable = useMemo(
    () => contents
      .filter((content) => content.status === 'aprovado' && content.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date)),
    [contents, today],
  );
  const isInstagram = (content: Content) => !content.channel || /instagram|multicanal|redes/i.test(content.channel);

  /* Fonte dos dados: exemplo no modo demo, Instagram conectado na versão real. */
  const realTimes = real && igInsights ? igInsights.bestTimes.map((times, index) => (times.length ? times : BEST_TIMES[index])) : null;
  const timesForDate = (dateIso: string) => (realTimes ? realTimes[new Date(`${dateIso}T12:00:00`).getDay()] : bestTimesFor(dateIso));
  const weekBest = realTimes || BEST_TIMES;
  const heatHours = real && igInsights ? REAL_HEATMAP_HOURS : HEATMAP_HOURS;
  const activity = real && igInsights
    ? heatHours.map((hour) => WEEKDAYS.map((_, weekday) => igInsights.heatmap[weekday]?.[parseInt(hour, 10)] ?? 0))
    : AUDIENCE_ACTIVITY;
  const suggestions = useMemo(
    () => (real ? (igInsights ? buildSuggestions(igInsights.media, rules, (offset) => timesForDate(isoDateOffset(offset))) : []) : SUGGESTIONS),
    [real, igInsights, rules], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const results = real ? [] : REPOST_RESULTS;

  function decide(item: RepostSuggestion, decision: Decision, message: string) {
    setDecisions({ ...decisions, [item.id]: decision });
    setModal(null);
    const previous = decisions;
    setToast({ message, undo: () => setDecisions(previous) });
  }

  function undoDecision(id: string) {
    const next = { ...decisions };
    delete next[id];
    setDecisions(next);
    setToast({ message: 'Decisão desfeita' });
  }

  function scheduleContent(content: Content, time: string) {
    setScheduled({ ...scheduled, [content.id]: { time } });
  }

  function scheduleAll() {
    const next = { ...scheduled };
    plannable.filter(isInstagram).forEach((content) => {
      if (!next[content.id]) next[content.id] = { time: timesForDate(content.date)[0] };
    });
    setScheduled(next);
    setToast({ message: 'Todos os planejados aprovados foram programados no melhor horário' });
  }

  const help = (title: string, items: ReactNode[]) => (
    <div className="qr-help">
      <strong>Para que serve: {title}</strong>
      <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </div>
  );

  const notConnected = (
    <div className="qr-empty">
      <strong>Conecte o Instagram para começar</strong>
      <p className="muted">O Queue Repost lê os posts, os insights e os melhores horários do perfil conectado. Sem conexão, não há o que analisar.</p>
      <button className="button button-primary" onClick={() => setTab('conexoes')} type="button">Ir para Conexões</button>
    </div>
  );

  /* ---------- Fila do dia ---------- */
  function renderQueue() {
    if (real && !igInsights) return insightsPending;
    if (real && !suggestions.length) {
      return (
        <div className="qr-empty">
          <strong>Nenhum post pronto para repost</strong>
          <p className="muted">Nenhum post de {connection.handle} passa pelas regras atuais (descanso mínimo de {rules.restDays} dias, formatos e temas bloqueados). Ajuste em Regras.</p>
          <button className="button" onClick={() => setTab('regras')} type="button">Abrir Regras</button>
        </div>
      );
    }
    const list = suggestions.filter((item) => item.day === day);
    const open = list.filter((item) => !stateOf(item));
    const visible = open.filter((item) => (!formatFilter || item.format === formatFilter) && (!funnelFilter || item.funnel === funnelFilter));
    const done = list.filter((item) => stateOf(item));
    const approved = list.filter((item) => stateOf(item) === 'agendado' || stateOf(item) === 'publicado').length;
    const rejected = list.filter((item) => stateOf(item) === 'recusado').length;
    const count = (stage: FunnelStage) => list.filter((item) => item.funnel === stage).length;
    const times = timesForDate(isoDateOffset(day));
    return (
      <>
        {help('a fila do dia', [
          <>Todo dia o Queue Repost separa <b>5 conteúdos antigos</b> do perfil conectado (carrosséis, Reels e posts) que merecem voltar ao feed, com nota e o motivo.</>,
          'Cada sugestão tem uma etapa do funil: topo (atrai e engaja), meio (educa e gera confiança) e fundo (converte em lead e venda).',
          <><b>Aprovar</b> agenda no melhor horário do perfil conectado ou publica agora. <b>Editar</b> muda legenda e horário. <b>Recusar</b> pede um motivo, que ensina o sistema.</>,
        ])}
        <div className="qr-row qr-row-between">
          <h3 className="qr-section-title">{DAY_NAMES[day + 1]}</h3>
          <div className="view-switch" aria-label="Dia">
            {[-1, 0, 1].map((offset) => (
              <button key={offset} aria-pressed={day === offset} onClick={() => setDay(offset)} type="button">{DAY_NAMES[offset + 1]}</button>
            ))}
          </div>
        </div>
        <div className="qr-stats">
          <StatCard label="Para decidir" value={open.length} hint={`de ${list.length} sugestões do dia`} tone="accent" />
          <StatCard label="Aprovados" value={approved} hint="agendados ou publicados" />
          <StatCard label="Recusados" value={rejected} hint="o motivo ensina o sistema" />
          <div className="qr-stat">
            <small>Melhores horários</small>
            <div className="qr-times">{times.map((time) => <span key={time}>{time}</span>)}</div>
            <span className="qr-stat-hint">do perfil {connection.handle}</span>
          </div>
          <div className="qr-stat">
            <small>Mix do funil</small>
            <div className="qr-mix">{FUNNEL_STAGES.map((stage) => <i key={stage.value} className={`funnel-${stage.value}`} style={{ flexGrow: count(stage.value) }} />)}</div>
            <div className="qr-mix-legend">
              {FUNNEL_STAGES.map((stage) => <span key={stage.value} className={`funnel-${stage.value}`}><i className="qr-dot" />{stage.short} <b>{count(stage.value)}</b></span>)}
            </div>
          </div>
        </div>
        <div className="qr-chips" role="group" aria-label="Filtrar">
          {([['', 'Todos'], ['carrossel', 'Carrosséis'], ['reels', 'Reels'], ['post', 'Posts']] as Array<[RepostFormat | '', string]>).map(([value, label]) => (
            <button key={label} aria-pressed={formatFilter === value} className="qr-chip" onClick={() => setFormatFilter(value)} type="button">
              {label} <em>{open.filter((item) => !value || item.format === value).length}</em>
            </button>
          ))}
          <span className="qr-sep" aria-hidden="true" />
          {FUNNEL_STAGES.map((stage) => (
            <button key={stage.value} aria-pressed={funnelFilter === stage.value} className={`qr-chip funnel-${stage.value}`} onClick={() => setFunnelFilter(funnelFilter === stage.value ? '' : stage.value)} type="button">
              <i className="qr-dot" />{stage.short} <em>{open.filter((item) => item.funnel === stage.value).length}</em>
            </button>
          ))}
        </div>
        <div className="qr-card-grid">
          {visible.map((item) => (
            <article key={item.id} className={`qr-card funnel-${item.funnel}`}>
              <Thumb item={item} />
              <div className="qr-card-body">
                <div className="qr-card-head">
                  <div className="qr-tags"><FunnelBadge stage={item.funnel} />{item.tags.slice(0, 1).map((tag) => <span key={tag} className="qr-tag">{tag}</span>)}</div>
                  <div className="qr-score" title="Nota do Queue Repost"><span>{item.score}</span><small>Score</small></div>
                </div>
                <h3>“{item.title}”</h3>
                <div className="qr-insights">
                  {(item.format === 'reels'
                    ? [[formatNumber(item.reach), 'reproduções'], [item.retention, 'retenção'], [formatNumber(item.saves), 'salvamentos'], item.dms != null ? [String(item.dms), 'DMs'] : [formatNumber(item.shares ?? 0), 'compartilh.']]
                    : [[formatNumber(item.reach), 'alcance'], [formatNumber(item.saves), 'salvamentos'], [formatNumber(item.shares ?? 0), 'compartilh.'], [item.engagement, 'engajamento']]
                  ).map(([value, label]) => <div key={label}><b>{value}</b><small>{label}</small></div>)}
                  {item.leads == null
                    ? <div className="qr-insight-lead"><b>{item.comments ?? '—'}</b><small>comentários</small></div>
                    : <div className="qr-insight-lead"><b>{item.leads}</b><small>leads{item.sales ? ` · ${item.sales} venda${item.sales > 1 ? 's' : ''}` : ''}</small></div>}
                </div>
                <p className="qr-why"><b>Por que agora:</b> {item.why}</p>
                <details className="qr-more">
                  <summary>{item.permalink ? 'Legenda e post original' : 'Legenda sugerida e origem dos leads'}</summary>
                  <div className="qr-caption"><small>{item.permalink ? 'Legenda' : item.format === 'reels' ? 'Nova legenda + capa' : 'Nova legenda'}{edits[item.id] ? ' · editada' : ''}</small>{captionOf(item) || 'Sem legenda'}</div>
                  {Object.keys(item.sources).length > 0 && (
                    <div className="qr-sources">
                      {(Object.entries(item.sources) as Array<[LeadSource, number]>).map(([source, value]) => (
                        <span key={source} className="qr-source">{SOURCE_LABELS[source]} · {value}</span>
                      ))}
                    </div>
                  )}
                  {item.permalink && <a href={item.permalink} rel="noreferrer" target="_blank">Ver post original no Instagram ↗</a>}
                </details>
                <div className="qr-when-big"><small>Vai sair</small><b>{dayLabel(item.day)}, {timeOf(item)}</b><span>melhor horário</span></div>
                <div className="qr-actions">
                  {canEdit ? (
                    <>
                      <button className="button button-primary qr-approve" onClick={() => setModal({ kind: 'approve', id: item.id })} type="button">✓ Aprovar e publicar</button>
                      <button className="button" onClick={() => setModal({ kind: 'edit', id: item.id })} type="button">Editar</button>
                      <button className="button" onClick={() => setModal({ kind: 'reject', id: item.id })} type="button">Recusar</button>
                    </>
                  ) : <span className="muted">Somente administradores e programadores aprovam reposts.</span>}
                </div>
              </div>
            </article>
          ))}
        </div>
        {!visible.length && open.length > 0 && <div className="qr-empty"><p className="muted">Nenhuma sugestão com esse filtro.</p></div>}
        {!open.length && day >= 0 && <div className="qr-empty"><strong>Tudo decidido para este dia.</strong></div>}
        {done.length > 0 && (
          <>
            <h3 className="qr-subtitle">Decididos neste dia</h3>
            <div className="qr-tile-grid">
              {done.map((item) => {
                const state = stateOf(item) as Decision['state'];
                const decision = decisions[item.id] ?? item.decided;
                const info = state === 'recusado'
                  ? decision?.reason
                  : state === 'agendado' ? `${dayLabel(item.day)}, ${decision?.at || timeOf(item)}` : `Publicado ${decision?.at}`;
                return (
                  <div key={item.id} className={`qr-tile qr-tile-${state}`}>
                    <div className="qr-tile-head"><span className={`qr-status qr-status-${state}`}>{state}</span><FunnelBadge stage={item.funnel} /></div>
                    <b className="qr-tile-title">{item.title}</b>
                    <span className="qr-tile-info">{FORMAT_LABELS[item.format]} · {info}</span>
                    {decisions[item.id] && <button className="button" onClick={() => undoDecision(item.id)} type="button">Desfazer</button>}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </>
    );
  }

  /* ---------- Programar planejados ---------- */
  function renderSchedule() {
    const instagram = plannable.filter(isInstagram);
    const others = plannable.filter((content) => !isInstagram(content));
    const done = instagram.filter((content) => scheduled[content.id]).length;
    return (
      <>
        {help('programar os planejados', [
          <>Mostra os conteúdos <b>aprovados</b> no planejamento de {workspaceName}, de hoje em diante.</>,
          'Cada card já traz os 3 melhores horários do dia em que o conteúdo vai sair, analisados do perfil conectado.',
          'Escolha o horário no card ou programe todos de uma vez no melhor horário.',
        ])}
        <div className="qr-stats">
          <StatCard label="Aprovados para o Instagram" value={instagram.length} hint="de hoje em diante" />
          <StatCard label="Programados" value={done} hint="com horário definido" tone="accent" />
          <StatCard label="Faltam programar" value={instagram.length - done} hint={instagram.length - done ? 'escolha o horário no card' : 'tudo programado ✓'} tone={instagram.length - done ? 'warn' : undefined} />
          <StatCard label="Outros canais" value={others.length} hint="não programados aqui" />
        </div>
        <div className="qr-row qr-row-end">
          <button className="button" onClick={onOpenPlanning} type="button">Abrir planejamento</button>
          {canEdit && instagram.length - done > 0 && <button className="button button-primary" onClick={scheduleAll} type="button">Programar todos no melhor horário</button>}
        </div>
        {!instagram.length && (
          <div className="qr-empty">
            <strong>Nenhum conteúdo aprovado para os próximos dias</strong>
            <p className="muted">Quando um conteúdo do planejamento for aprovado, ele aparece aqui para ser programado.</p>
          </div>
        )}
        <div className="qr-tile-grid qr-tile-grid-wide">
          {instagram.map((content) => {
            const times = timesForDate(content.date);
            const current = scheduled[content.id];
            const date = new Date(`${content.date}T12:00:00`);
            return (
              <div key={content.id} className={`qr-tile qr-plan-tile ${current ? 'qr-tile-agendado' : 'qr-tile-pending'}`}>
                <div className="qr-tile-head">
                  <div className="qr-date-big"><b>{date.getDate()}</b><span>{date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}<small>{WEEKDAYS[date.getDay()]}</small></span></div>
                  <span className={`qr-status ${current ? 'qr-status-agendado' : 'qr-status-pendente'}`}>{current ? `Programado · ${current.time}` : 'Sem horário'}</span>
                </div>
                <div className="qr-tags"><FunnelBadge stage={content.funnelStage} /><span className="qr-tag">{[getChannelLabel(content.channel), content.format].filter(Boolean).join(' · ') || 'Conteúdo'}</span></div>
                <b className="qr-tile-title">{content.title}</b>
                {content.caption && <span className="qr-tile-info qr-clamp">{content.caption}</span>}
                <div className="qr-plan-times" role="group" aria-label={`Horários para ${content.title}`}>
                  <small>Melhores horários de {WEEKDAYS[date.getDay()].toLowerCase()}</small>
                  <div>
                    {times.map((time, index) => (
                      <button key={time} aria-pressed={current?.time === time} className="qr-chip" disabled={!canEdit} onClick={() => scheduleContent(content, time)} type="button">
                        {time}{index === 0 ? ' ★' : ''}
                      </button>
                    ))}
                  </div>
                </div>
                {canEdit && (current ? (
                  <button className="button" onClick={() => { const next = { ...scheduled }; delete next[content.id]; setScheduled(next); }} type="button">Cancelar programação</button>
                ) : <button className="button button-primary" onClick={() => scheduleContent(content, times[0])} type="button">Programar às {times[0]}</button>)}
              </div>
            );
          })}
        </div>
        {others.length > 0 && (
          <>
            <h3 className="qr-subtitle">Outros canais (não programados pelo Queue Repost)</h3>
            <div className="qr-tile-grid">
              {others.map((content) => (
                <div key={content.id} className="qr-tile qr-tile-muted">
                  <span className="qr-tag">{getChannelLabel(content.channel)}</span>
                  <b className="qr-tile-title">{content.title}</b>
                  <span className="qr-tile-info">{new Date(`${content.date}T12:00:00`).toLocaleDateString('pt-BR')}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </>
    );
  }

  const insightsPending = (
    <div className="qr-empty">
      {igError ? (
        <>
          <strong>Não foi possível ler o Instagram</strong>
          <p className="muted">{igError}</p>
          <button className="button button-primary" onClick={() => void loadInsights(true)} type="button">Tentar de novo</button>
        </>
      ) : (
        <>
          <strong>Lendo os posts e os insights de {connection.handle}…</strong>
          <p className="muted">Na primeira vez pode levar até um minuto.</p>
        </>
      )}
    </div>
  );

  function renderRealResults() {
    if (!igInsights) return insightsPending;
    const { current, previous } = igInsights.account;
    const change = (key: string): [string, boolean] | null => {
      if (!(key in current) || !previous[key]) return null;
      const value = percentChange(previous[key], current[key]);
      return [`${value >= 0 ? '+' : ''}${value}%`, value >= 0];
    };
    const kpis: Array<[string, string, [string, boolean] | null]> = [
      ['Seguidores', igInsights.profile.followers != null ? formatNumber(igInsights.profile.followers) : '—', null],
      ...([['reach', 'Alcance'], ['views', 'Visualizações'], ['accounts_engaged', 'Contas engajadas'], ['total_interactions', 'Interações'],
        ['profile_views', 'Visitas ao perfil'], ['website_clicks', 'Cliques no link da bio'], ['likes', 'Curtidas'], ['comments', 'Comentários'],
        ['saves', 'Salvamentos'], ['shares', 'Compartilhamentos']] as Array<[string, string]>)
        .filter(([key]) => key in current)
        .map(([key, label]): [string, string, [string, boolean] | null] => [label, formatNumber(current[key]), change(key)]),
    ];
    const reachOf = (item: InstagramInsights['media'][number]) => item.reach ?? item.views ?? 0;
    const byFormat = (Object.keys(FORMAT_LABELS) as RepostFormat[]).map((format) => {
      const items = igInsights.media.filter((item) => item.type === format);
      const avg = items.length ? Math.round(items.reduce((sum, item) => sum + reachOf(item), 0) / items.length) : 0;
      return { format, count: items.length, avg };
    });
    const maxFormat = Math.max(1, ...byFormat.map((item) => item.avg));
    const top = [...igInsights.media].sort((a, b) => reachOf(b) - reachOf(a)).slice(0, 5);
    const sourceLabel = igInsights.bestTimesSource === 'online_followers'
      ? 'Seguidores online por hora, últimos 30 dias'
      : igInsights.bestTimesSource === 'engagement' ? 'Engajamento dos seus posts por dia e horário' : 'Horários de referência (poucos dados ainda)';
    return (
      <>
        {help('os resultados', [
          <><b>Métricas do perfil:</b> o que o Instagram entrega sobre {connection.handle} nos últimos 30 dias, comparado com os 30 dias anteriores.</>,
          <><b>Melhores horários:</b> calculados do perfil conectado; são os horários que o Queue Repost usa para agendar.</>,
          <><b>Antes × depois:</b> aparece aqui assim que os primeiros reposts forem publicados.</>,
        ])}
        <div className="qr-row qr-row-between">
          <h3 className="qr-section-title">Métricas de {connection.handle} · últimos 30 dias</h3>
          <button className="button" disabled={igInsightsLoading} onClick={() => void loadInsights(true)} type="button">{igInsightsLoading ? 'Atualizando…' : 'Atualizar dados'}</button>
        </div>
        <div className="qr-kpis">
          {kpis.map(([label, value, delta]) => (
            <div key={label} className="qr-kpi"><small>{label}</small><b>{value}</b>
              {delta ? <span className={delta[1] ? 'qr-up' : 'qr-down'}>{delta[1] ? '▲' : '▼'} {delta[0]} vs 30 dias anteriores</span> : <span className="muted">agora</span>}
            </div>
          ))}
        </div>
        <div className="qr-two">
          <div className="qr-box">
            <h4>Melhores horários do seu público</h4>
            <small>{sourceLabel} · horário de Brasília</small>
            <div className="qr-heat">
              <span />
              {WEEKDAYS.map((weekday) => <span key={weekday}>{weekday}</span>)}
              {activity.map((row, rowIndex) => (
                <FragmentRow key={heatHours[rowIndex]} label={heatHours[rowIndex]} row={row} />
              ))}
            </div>
          </div>
          <div className="qr-box">
            <h4>Posts com maior alcance</h4>
            <small>Entre os {igInsights.media.length} posts mais recentes</small>
            <div className="qr-result-list">
              {top.map((item) => (
                <a key={item.id} className="qr-result-link" href={item.permalink} rel="noreferrer" target="_blank">
                  <Thumb item={{ tone: 3, format: item.type, thumbnail: item.thumbnail }} small />
                  <span><b>{item.caption.split('\n')[0] || 'Sem legenda'}</b><small>{FORMAT_LABELS[item.type]} · {new Date(item.timestamp).toLocaleDateString('pt-BR')}</small></span>
                  <b>{formatNumber(reachOf(item))}</b>
                </a>
              ))}
            </div>
          </div>
        </div>
        <div className="qr-two">
          <div className="qr-box"><h4>Alcance médio por formato</h4><small>Posts recentes do perfil</small>
            {byFormat.map(({ format, count, avg }) => (
              <div key={format} className="qr-bar-row"><span>{FORMAT_LABELS[format]}<small>{count ? `${formatNumber(avg)} · ${count} post(s)` : 'sem posts'}</small></span><Track value={avg} max={maxFormat} tone="accent" /></div>
            ))}
          </div>
          <div className="qr-box"><h4>Antes × depois do repost</h4>
            <p className="muted">Quando os primeiros reposts forem publicados, este quadro compara cada repost com o post original: alcance, salvamentos, compartilhamentos e seguidores.</p>
          </div>
        </div>
        {igInsights.warnings.length > 0 && <div className="qr-help"><strong>Observações do Instagram</strong><ul>{igInsights.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>}
        <p className="qr-note">Atualizado em {new Date(igInsights.fetchedAt).toLocaleString('pt-BR')}.</p>
      </>
    );
  }

  /* ---------- Resultados ---------- */
  function renderResults() {
    if (real) return renderRealResults();
    const result = REPOST_RESULTS.find((item) => item.id === selectedResult) || REPOST_RESULTS[0];
    const factor = period === 7 ? 0.24 : period === 90 ? 2.9 : 1;
    const scaled = (value: number) => formatNumber(Math.round(value * factor));
    const kpis: Array<[string, string, string, boolean]> = [
      ['Seguidores', '18.942', '+612', true], ['Alcance', scaled(412000), '+18%', true], ['Impressões', scaled(1240000), '+21%', true],
      ['Visitas ao perfil', scaled(9840), '+14%', true], ['Cliques no link da bio', scaled(1310), '+9%', true], ['Taxa de engajamento', '5,4%', '+0,6 p.p.', true],
      ['Salvamentos', scaled(14200), '+24%', true], ['Compartilhamentos', scaled(6100), '+17%', true], ['Reproduções de Reels', scaled(688000), '+31%', true],
      ['Conversas iniciadas (DM)', scaled(530), '-4%', false], ['Leads', scaled(128), '+22%', true], ['Alcance de não seguidores', '64%', '+5 p.p.', true],
    ];
    const days = Array.from({ length: 30 }, (_, index) => {
      const repost = [2, 3, 5, 8, 9, 12, 15, 16, 19, 22, 23, 26, 27, 28, 29].includes(index);
      return { value: 40 + ((index * 37) % 29) + (repost ? 22 : 0) + index * 0.6, repost };
    });
    const maxDay = Math.max(...days.map((item) => item.value));
    return (
      <>
        {help('os resultados', [
          <><b>Antes × depois:</b> escolha um repost e compare, lado a lado, o post original e o repost em cada métrica.</>,
          <><b>Métricas do perfil:</b> tudo o que o Instagram entrega sobre {connection.handle}, comparado com o período anterior.</>,
          <><b>Melhores horários:</b> o mapa vem da atividade do público do perfil conectado e é o que o Queue Repost usa para agendar.</>,
        ])}
        <h3 className="qr-subtitle">Antes × depois do repost</h3>
        <div className="qr-ba">
          <div className="qr-box">
            <div className="qr-card-head">
              <div>
                <div className="qr-tags"><FunnelBadge stage={result.funnel} /><span className="qr-tag">{FORMAT_LABELS[result.format]}</span></div>
                <h4 className="qr-ba-title">“{result.title}”</h4>
                <small>Repostado em {result.date} · primeiros 7 dias de cada publicação</small>
              </div>
              <div className="qr-ba-total"><small>Alcance</small><Delta before={result.before.alc} after={result.after.alc} large /></div>
            </div>
            <div className="qr-scroll">
              <table className="qr-table">
                <thead><tr><th>Métrica</th><th>Antes (original)</th><th>Depois (repost)</th><th>Variação</th></tr></thead>
                <tbody>
                  {METRIC_LABELS.map(([key, label, unit = '']) => {
                    const max = Math.max(result.before[key], result.after[key]);
                    return (
                      <tr key={key}>
                        <td>{label}</td>
                        <td><span className="qr-duo">{formatNumber(result.before[key])}{unit}<Track value={result.before[key]} max={max} tone="soft" /></span></td>
                        <td><span className="qr-duo"><b>{formatNumber(result.after[key])}{unit}</b><Track value={result.after[key]} max={max} tone="accent" /></span></td>
                        <td><Delta before={result.before[key]} after={result.after[key]} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <div className="qr-result-list">
            <small className="muted">Reposts recentes · clique para comparar</small>
            {REPOST_RESULTS.map((item) => (
              <button key={item.id} aria-pressed={item.id === result.id} onClick={() => setSelectedResult(item.id)} type="button">
                <Thumb item={item} small />
                <span><b>{item.title}</b><small>{FORMAT_LABELS[item.format]} · {item.date}</small></span>
                <Delta before={item.before.alc} after={item.after.alc} />
              </button>
            ))}
          </div>
        </div>
        <div className="qr-row qr-row-between">
          <h3 className="qr-subtitle">Métricas do perfil {connection.handle} · últimos {period} dias</h3>
          <div className="view-switch" aria-label="Período">
            {[7, 30, 90].map((value) => <button key={value} aria-pressed={period === value} onClick={() => setPeriod(value)} type="button">{value} dias</button>)}
          </div>
        </div>
        <div className="qr-kpis">
          {kpis.map(([label, value, change, up]) => (
            <div key={label} className="qr-kpi"><small>{label}</small><b>{value}</b><span className={up ? 'qr-up' : 'qr-down'}>{up ? '▲' : '▼'} {change} vs período anterior</span></div>
          ))}
        </div>
        <div className="qr-two">
          <div className="qr-box">
            <h4>Alcance diário</h4>
            <small><i className="qr-key qr-key-accent" /> dias com repost · <i className="qr-key" /> dias sem repost</small>
            <div className="qr-days">{days.map((item, index) => <i key={index} className={item.repost ? 'qr-repost-day' : ''} style={{ height: `${(item.value / maxDay) * 100}%` }} />)}</div>
          </div>
          <div className="qr-box">
            <h4>Melhores horários do seu público</h4>
            <small>Atividade dos seguidores de {connection.handle} · a borda marca o horário usado para agendar</small>
            <div className="qr-heat">
              <span />
              {WEEKDAYS.map((weekday) => <span key={weekday}>{weekday}</span>)}
              {activity.map((row, rowIndex) => (
                <FragmentRow key={heatHours[rowIndex]} label={heatHours[rowIndex]} row={row} />
              ))}
            </div>
          </div>
        </div>
        <div className="qr-three">
          <div className="qr-box"><h4>Repost por formato</h4><small>Ganho médio de alcance vs original</small>
            {([['Reels', '+38%', 76], ['Carrossel', '+24%', 48], ['Post', '+19%', 38]] as Array<[string, string, number]>).map(([label, value, width]) => (
              <div key={label} className="qr-bar-row"><span>{label}<small>{value}</small></span><Track value={width} max={100} tone="accent" /></div>
            ))}
          </div>
          <div className="qr-box"><h4>Repost por etapa do funil</h4><small>O que cada etapa entregou no mês</small>
            {([['topo', '124 mil de alcance', 100], ['meio', '3.900 salvamentos', 62], ['fundo', '29 leads · 6 vendas', 48]] as Array<[FunnelStage, string, number]>).map(([stage, value, width]) => (
              <div key={stage} className="qr-bar-row"><span>{FUNNEL_STAGES.find((item) => item.value === stage)?.label}<small>{value}</small></span><Track value={width} max={100} tone={stage} /></div>
            ))}
          </div>
          <div className="qr-box"><h4>Público</h4><small>Quem segue {connection.handle}</small>
            {([['25–34 anos', '46%', 46], ['35–44 anos', '27%', 27], ['18–24 anos', '14%', 14], ['São Paulo', '22%', 22], ['Rio de Janeiro', '9%', 9]] as Array<[string, string, number]>).map(([label, value, width]) => (
              <div key={label} className="qr-bar-row"><span>{label}<small>{value}</small></span><Track value={width} max={100} /></div>
            ))}
          </div>
        </div>
      </>
    );
  }

  /* ---------- Agenda e publicados ---------- */
  function renderAgenda() {
    const queued = suggestions.filter((item) => decisions[item.id] && decisions[item.id].state === 'agendado');
    const publishedNow = suggestions.filter((item) => decisions[item.id]?.state === 'publicado');
    const planned = plannable.filter((content) => scheduled[content.id]);
    const avgGain = results.length ? Math.round(results.reduce((sum, item) => sum + percentChange(item.before.alc, item.after.alc), 0) / results.length) : 0;
    const leadsGained = results.reduce((sum, item) => sum + item.after.lead, 0);
    return (
      <>
        {help('a agenda e os publicados', [
          'Junta tudo o que vai sair no Instagram: reposts aprovados na fila e conteúdos planejados que você programou.',
          'Os reposts publicados mostram, em destaque, quanto o repost alcançou a mais que o original.',
        ])}
        <div className="qr-stats">
          <StatCard label="Agendados" value={queued.length + planned.length} hint={`${queued.length} reposts · ${planned.length} planejados`} tone="accent" />
          <StatCard label="Publicados" value={results.length + publishedNow.length} hint="reposts recentes" />
          <StatCard label="Alcance a mais" value={`${avgGain >= 0 ? '+' : ''}${avgGain}%`} hint="média repost × original" tone={avgGain >= 0 ? 'up' : 'down'} />
          <StatCard label="Leads dos reposts" value={leadsGained} hint="nos primeiros 7 dias" />
        </div>
        <h3 className="qr-section-title">Agendados</h3>
        {!queued.length && !planned.length && <div className="qr-empty"><p className="muted">Nada agendado ainda. Aprove sugestões na Fila do dia ou programe conteúdos planejados.</p></div>}
        <div className="qr-tile-grid">
          {queued.map((item) => (
            <div key={item.id} className="qr-tile qr-tile-agendado">
              <div className="qr-tile-head"><span className="qr-when-chip">{dayLabel(item.day)} · <b>{timeOf(item)}</b></span><span className="qr-status qr-status-agendado">Repost</span></div>
              <b className="qr-tile-title">{item.title}</b>
              <div className="qr-tags"><FunnelBadge stage={item.funnel} /><span className="qr-tag">{FORMAT_LABELS[item.format]}</span></div>
            </div>
          ))}
          {planned.map((content) => (
            <div key={content.id} className="qr-tile qr-tile-agendado">
              <div className="qr-tile-head"><span className="qr-when-chip">{new Date(`${content.date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} · <b>{scheduled[content.id].time}</b></span><span className="qr-status qr-status-planejado">Planejado</span></div>
              <b className="qr-tile-title">{content.title}</b>
              <div className="qr-tags"><FunnelBadge stage={content.funnelStage} /><span className="qr-tag">{content.format || 'Conteúdo'}</span></div>
            </div>
          ))}
        </div>
        <h3 className="qr-section-title">Publicados</h3>
        <div className="qr-tile-grid">
          {publishedNow.map((item) => (
            <div key={item.id} className="qr-tile qr-tile-publicado">
              <div className="qr-tile-head"><span className="qr-status qr-status-publicado">Publicado agora</span><FunnelBadge stage={item.funnel} /></div>
              <b className="qr-tile-title">{item.title}</b>
              <span className="qr-tile-info">{FORMAT_LABELS[item.format]} · os resultados aparecem em até 24 h</span>
            </div>
          ))}
          {results.map((item) => {
            const max = Math.max(item.before.alc, item.after.alc);
            return (
              <div key={item.id} className="qr-tile qr-tile-publicado">
                <div className="qr-tile-head"><span className="qr-status qr-status-publicado">Publicado · {item.date}</span><FunnelBadge stage={item.funnel} /></div>
                <b className="qr-tile-title">{item.title}</b>
                <div className="qr-gain"><Delta before={item.before.alc} after={item.after.alc} large /><small>de alcance vs original</small></div>
                <div className="qr-pub-cmp">
                  <small>Original</small><Track value={item.before.alc} max={max} tone="soft" /><small>{formatNumber(item.before.alc)}</small>
                  <small>Repost</small><Track value={item.after.alc} max={max} tone="accent" /><b>{formatNumber(item.after.alc)}</b>
                </div>
                <span className="qr-tile-info">{FORMAT_LABELS[item.format]} · leads {item.before.lead} → <b>{item.after.lead}</b></span>
                <button className="button" onClick={() => { setSelectedResult(item.id); setTab('resultados'); }} type="button">Ver antes × depois</button>
              </div>
            );
          })}
        </div>
      </>
    );
  }

  /* ---------- Regras ---------- */
  function renderRules() {
    const total = rules.mix.topo + rules.mix.meio + rules.mix.fundo;
    const step = (stage: FunnelStage, delta: number) => {
      const value = rules.mix[stage] + delta;
      if (value < 0 || total + delta > 5) return;
      setRules({ ...rules, mix: { ...rules.mix, [stage]: value } });
    };
    const rule = (title: string, text: string, example: string | null, control: ReactNode) => (
      <div className="qr-rule">
        <div><h4>{title}</h4><p className="muted">{text}</p>{example && <p className="qr-example">{example}</p>}</div>
        <div>{control}</div>
      </div>
    );
    return (
      <>
        {help('as regras', [
          'Aqui você ajusta como o Queue Repost escolhe as 5 sugestões de cada dia. Cada regra traz um exemplo do que muda na prática.',
          'As mudanças valem a partir da próxima fila. A aprovação manual é sempre obrigatória: nada é publicado sem o seu sim.',
        ])}
        <div className="qr-rules">
          {rule('Mistura do funil (5 por dia)', 'Das 5 sugestões diárias, quantas são de cada etapa do funil.', 'Exemplo: 2 de topo para crescer, 2 de meio para educar, 1 de fundo para vender.', (
            <>
              {FUNNEL_STAGES.map((stage) => (
                <div key={stage.value} className="qr-stepper">
                  <FunnelBadge stage={stage.value} long />
                  <span>
                    <button className="icon-button" disabled={!canEdit} onClick={() => step(stage.value, -1)} type="button" aria-label={`Menos ${stage.label}`}>−</button>
                    <b>{rules.mix[stage.value]}</b>
                    <button className="icon-button" disabled={!canEdit} onClick={() => step(stage.value, 1)} type="button" aria-label={`Mais ${stage.label}`}>+</button>
                  </span>
                </div>
              ))}
              <small className={total === 5 ? 'qr-up' : 'qr-down'}>{total} de 5 {total === 5 ? '✓' : '· ajuste para somar 5'}</small>
            </>
          ))}
          {rule('Descanso mínimo', 'Quanto tempo um post espera antes de voltar ao feed, contando a última publicação ou repost.', `Exemplo: com ${rules.restDays} dias, um post repostado hoje só volta a ser sugerido depois desse prazo.`, (
            <label className="qr-range"><span>Esperar <b>{rules.restDays} dias</b></span>
              <input disabled={!canEdit} type="range" min={30} max={365} step={15} value={rules.restDays} onChange={(event) => setRules({ ...rules, restDays: Number(event.target.value) })} />
            </label>
          ))}
          {rule('Peso de leads', 'Quanto o sistema valoriza posts que trouxeram clientes, mesmo com pouco alcance. O restante vai para engajamento.', 'Exemplo: em 70%, um Reels com 2 mil views e 4 leads passa na frente de um com 30 mil views e nenhum lead.', (
            <label className="qr-range"><span>Engajamento <b>{100 - rules.leadWeight}%</b> · Leads <b>{rules.leadWeight}%</b></span>
              <input disabled={!canEdit} type="range" min={0} max={100} step={5} value={rules.leadWeight} onChange={(event) => setRules({ ...rules, leadWeight: Number(event.target.value) })} />
            </label>
          ))}
          {rule('Formatos permitidos', 'Que tipos de conteúdo podem entrar na fila.', 'Exemplo: desmarque Post para receber só Reels e carrosséis.', (
            <div className="qr-chips">
              {(Object.keys(FORMAT_LABELS) as RepostFormat[]).map((format) => (
                <label key={format} className="qr-check">
                  <input
                    disabled={!canEdit}
                    type="checkbox"
                    checked={rules.formats.includes(format)}
                    onChange={(event) => setRules({ ...rules, formats: event.target.checked ? [...rules.formats, format] : rules.formats.filter((item) => item !== format) })}
                  />
                  {FORMAT_LABELS[format]}
                </label>
              ))}
            </div>
          ))}
          {rule('Horário de publicação', `Sempre o melhor horário do público, analisado do perfil conectado (${connection.handle}) e atualizado toda semana. Vale para reposts e para os conteúdos planejados.`, null, (
            <div className="qr-best-week">
              {weekBest.map((times, index) => <div key={WEEKDAYS[index]}><small>{WEEKDAYS[index]}</small><b>{times[0]}</b><span>{times.slice(1).join(' · ')}</span></div>)}
            </div>
          ))}
          {rule('Temas bloqueados', 'Posts que falam desses assuntos nunca são sugeridos: promoções, avisos com data e assuntos que você não quer repetir.', 'Digite e aperte Enter para adicionar.', (
            <div className="qr-tagbox">
              {rules.blocked.map((theme) => (
                <span key={theme}>{theme}{canEdit && <button onClick={() => setRules({ ...rules, blocked: rules.blocked.filter((item) => item !== theme) })} type="button" aria-label={`Remover ${theme}`}>×</button>}</span>
              ))}
              {canEdit && (
                <input
                  value={newTheme}
                  placeholder="Novo tema…"
                  onChange={(event) => setNewTheme(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    const theme = newTheme.trim();
                    if (theme && !rules.blocked.includes(theme)) setRules({ ...rules, blocked: [...rules.blocked, theme] });
                    setNewTheme('');
                  }}
                />
              )}
            </div>
          ))}
          <div className="qr-lock">Aprovação manual obrigatória: sempre ligada</div>
          {canEdit && <div className="qr-row"><button className="button" onClick={() => { setRules(DEFAULT_RULES); setToast({ message: 'Regras restauradas' }); }} type="button">Restaurar padrão</button></div>}
        </div>
      </>
    );
  }

  /* ---------- Conexões ---------- */
  function renderConnections() {
    const sources: Array<[string, string, string[]]> = [
      ['Zoho CRM', 'Leads e negócios', ['Novos leads e o campo de origem', 'Status do negócio e vendas', 'Ligação lead ↔ post']],
      ['WhatsApp', 'WhatsApp Business', ['Conversas iniciadas pelo link com código', 'Qual post levou à conversa']],
      ['Link da bio', 'Links com UTM', ['Cliques por link', 'Qual post estava em destaque quando o lead chegou']],
    ];
    return (
      <>
        {help('as conexões', [
          'O Instagram é obrigatório: é dele que vêm os posts, os insights, os melhores horários e a publicação.',
          'As outras conexões dizem quais posts trouxeram leads. Novas conexões entram aqui conforme as integrações forem criadas.',
        ])}
        <div className="qr-conns">
          <div className="qr-conn qr-conn-main">
            <header>
              {real && igAccount?.profilePictureUrl
                ? <img alt="" className="qr-conn-avatar" referrerPolicy="no-referrer" src={igAccount.profilePictureUrl} />
                : <span className="qr-conn-icon">IG</span>}
              <div>
                <h4>Instagram{connection.connected ? ` · ${connection.handle}` : ''}</h4>
                <small>
                  {real && igLoading ? 'Verificando conexão…'
                    : real && igAccount ? [igAccount.name, igAccount.followers != null ? `${formatNumber(igAccount.followers)} seguidores` : '', igAccount.mediaCount != null ? `${igAccount.mediaCount} posts` : ''].filter(Boolean).join(' · ')
                      : connection.connected ? `Conta Business · ${connection.handle}` : 'Não conectado'}
                </small>
              </div>
              <span className={`qr-status ${connection.connected ? 'qr-status-publicado' : 'qr-status-recusado'}`}>{connection.connected ? 'conectado' : 'desconectado'}</span>
            </header>
            <ul><li>Posts, carrosséis e Reels com as mídias originais</li><li>Insights de cada post e do perfil</li><li>Melhores horários do público</li><li>Publicação após a sua aprovação (próxima etapa)</li></ul>
            {real ? (
              <>
                {igConfigured === false && (
                  <p className="qr-warn">O app do Instagram ainda não foi configurado no servidor. O administrador do sistema precisa cadastrar o INSTAGRAM_APP_ID e o INSTAGRAM_APP_SECRET no Supabase.</p>
                )}
                {igError && <p className="qr-warn">{igError}</p>}
                {canEdit && !igLoading && (igAccount ? (
                  <div className="qr-row">
                    <button className="button" disabled={igInsightsLoading} onClick={() => void loadInsights(true)} type="button">{igInsightsLoading ? 'Atualizando…' : 'Atualizar dados'}</button>
                    <button className="button" disabled={igBusy} onClick={() => void connectInstagram()} type="button">Reconectar</button>
                    <button className="button" disabled={igBusy} onClick={() => void disconnect()} type="button">Desconectar</button>
                  </div>
                ) : (
                  <button className="button button-primary qr-connect" disabled={igBusy || igConfigured === false} onClick={() => void connectInstagram()} type="button">
                    {igBusy ? 'Abrindo o Instagram…' : 'Conectar com o Instagram'}
                  </button>
                ))}
                {!canEdit && !igAccount && <p className="muted">Peça a um administrador ou programador da empresa para conectar o Instagram.</p>}
                <p className="qr-note">
                  Login oficial da Meta. Funciona com contas profissionais (Empresa ou Criador de conteúdo). O token de acesso fica guardado só no servidor e é renovado automaticamente.
                  {igAccount?.tokenExpiresAt ? ` Conexão válida até ${new Date(igAccount.tokenExpiresAt).toLocaleDateString('pt-BR')}.` : ''}
                </p>
              </>
            ) : (
              <>
                {canEdit && (connection.connected ? (
                  <button className="button" onClick={() => void disconnect()} type="button">Desconectar</button>
                ) : (
                  <form className="qr-row" onSubmit={(event) => {
                    event.preventDefault();
                    const value = new FormData(event.currentTarget).get('handle');
                    const handle = typeof value === 'string' && value.trim() ? `@${value.trim().replace(/^@/, '')}` : '';
                    if (handle) setDemoConnection({ connected: true, handle });
                  }}>
                    <input className="qr-input" name="handle" placeholder="@perfil" aria-label="Perfil do Instagram" required />
                    <button className="button button-primary" type="submit">Conectar (demonstração)</button>
                  </form>
                ))}
                <p className="qr-note">Modo demonstração: a conexão é simulada e os dados são de exemplo.</p>
              </>
            )}
          </div>
          {sources.map(([title, subtitle, items]) => (
            <div key={title} className="qr-conn">
              <header><span className="qr-conn-icon">{title.slice(0, 2)}</span><div><h4>{title}</h4><small>{subtitle}</small></div><span className="qr-status qr-status-recusado">em breve</span></header>
              <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          ))}
        </div>
      </>
    );
  }

  /* ---------- Modais ---------- */
  const modalItem = modal ? suggestions.find((item) => item.id === modal.id) : undefined;
  function renderModal() {
    if (!modal || !modalItem) return null;
    const item = modalItem;
    let body: ReactNode = null;
    if (modal.kind === 'approve') {
      body = (
        <form onSubmit={(event) => {
          event.preventDefault();
          const mode = new FormData(event.currentTarget).get('mode');
          if (mode === 'now') decide(item, { state: 'publicado', at: 'agora há pouco' }, 'Publicado no Instagram (teste)');
          else decide(item, { state: 'agendado', at: timeOf(item) }, `Agendado para ${dayLabel(item.day).toLowerCase()}, ${timeOf(item)}`);
        }}>
          <h2 id="qr-modal-title">Publicar no Instagram</h2>
          <p className="muted">“{item.title}” · {FORMAT_LABELS[item.format]} · {connection.handle}</p>
          <div className="qr-caption"><small>Legenda</small>{captionOf(item)}</div>
          <label className="qr-option"><input type="radio" name="mode" value="schedule" defaultChecked /><span><b>Agendar para {dayLabel(item.day).toLowerCase()}, {timeOf(item)}</b><small>Melhor horário do perfil conectado</small></span></label>
          <label className="qr-option"><input type="radio" name="mode" value="now" /><span><b>Publicar agora</b><small>Vai para o feed em instantes</small></span></label>
          <p className="qr-note">{real
            ? 'A publicação automática no Instagram é a próxima etapa: por enquanto a aprovação fica registrada aqui no Queue Repost.'
            : 'Demonstração: nada é publicado de verdade.'}</p>
          <div className="qr-modal-footer"><button className="button" onClick={() => setModal(null)} type="button">Cancelar</button><button className="button button-primary" type="submit">Confirmar</button></div>
        </form>
      );
    } else if (modal.kind === 'edit') {
      const dayIso = isoDateOffset(item.day);
      const options = Array.from(new Set([item.time, ...timesForDate(dayIso)]));
      body = (
        <form onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setEdits({ ...edits, [item.id]: { caption: String(data.get('caption') || ''), time: String(data.get('time') || item.time) } });
          setModal(null);
          setToast({ message: 'Alterações salvas' });
        }}>
          <h2 id="qr-modal-title">Editar antes de publicar</h2>
          <p className="muted">“{item.title}”</p>
          <label className="qr-field">Legenda<textarea name="caption" rows={6} defaultValue={captionOf(item)} /></label>
          <label className="qr-field">Horário (melhores do perfil conectado)
            <select name="time" defaultValue={timeOf(item)}>{options.map((time) => <option key={time} value={time}>{dayLabel(item.day)}, {time}</option>)}</select>
          </label>
          <div className="qr-modal-footer"><button className="button" onClick={() => setModal(null)} type="button">Cancelar</button><button className="button button-primary" type="submit">Salvar alterações</button></div>
        </form>
      );
    } else {
      body = (
        <form onSubmit={(event) => {
          event.preventDefault();
          decide(item, { state: 'recusado', reason: String(new FormData(event.currentTarget).get('reason')) }, 'Sugestão recusada');
        }}>
          <h2 id="qr-modal-title">Recusar sugestão</h2>
          <p className="muted">Por quê? Isso ajuda o Queue Repost a acertar as próximas.</p>
          {REJECT_REASONS.map((reason, index) => (
            <label key={reason} className="qr-option"><input type="radio" name="reason" value={reason} defaultChecked={index === 0} /><span><b>{reason}</b></span></label>
          ))}
          <div className="qr-modal-footer"><button className="button" onClick={() => setModal(null)} type="button">Cancelar</button><button className="button button-danger" type="submit">Recusar</button></div>
        </form>
      );
    }
    return (
      <div className="qr-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}>
        <section className="qr-modal" role="dialog" aria-modal="true" aria-labelledby="qr-modal-title">{body}</section>
      </div>
    );
  }

  const needsConnection = !(real && igLoading) && !connection.connected && (tab === 'fila' || tab === 'resultados');
  const pendingToday = suggestions.filter((item) => item.day === 0 && !stateOf(item)).length;

  return (
    <section className="queue-repost" aria-label="Queue Repost">
      <nav className="breadcrumb" aria-label="Você está em">
        <a href={getHomeHref()} onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onOpenPlanning();
          window.scrollTo({ top: 0 });
        }}>← Início</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Queue Repost</span>
      </nav>
      <div className="toolbar">
        <div>
          <p className="eyebrow">RECICLAGEM E PROGRAMAÇÃO DE CONTEÚDO</p>
          <h2>Queue Repost</h2>
          <p className="muted qr-lead">{connection.connected ? <>Conectado a <b>{connection.handle}</b> · {workspaceName}</> : <>Instagram não conectado · {workspaceName}</>}</p>
        </div>
        {real ? (igInsights && <span className="qr-sample qr-sample-live">Dados do Instagram · {new Date(igInsights.fetchedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>) : <span className="qr-sample">Demonstração · dados de exemplo</span>}
      </div>
      <nav className="qr-tabs" aria-label="Seções do Queue Repost">
        {TABS.map(([value, label]) => (
          <button key={value} aria-current={tab === value ? 'page' : undefined} onClick={() => setTab(value)} type="button">
            {label}
            {value === 'fila' && connection.connected && pendingToday > 0 && <span className="qr-badge">{pendingToday}</span>}
            {value === 'programar' && plannable.filter(isInstagram).length > 0 && <span className="qr-badge">{plannable.filter(isInstagram).length}</span>}
          </button>
        ))}
      </nav>
      {needsConnection ? notConnected : (
        <>
          {tab === 'fila' && renderQueue()}
          {tab === 'programar' && renderSchedule()}
          {tab === 'resultados' && renderResults()}
          {tab === 'agenda' && renderAgenda()}
          {tab === 'regras' && renderRules()}
          {tab === 'conexoes' && renderConnections()}
        </>
      )}
      {renderModal()}
      {toast && (
        <div className="qr-toast" role="status">
          <span>{toast.message}</span>
          {toast.undo && <button onClick={() => { toast.undo?.(); setToast(null); }} type="button">Desfazer</button>}
        </div>
      )}
    </section>
  );
}

function FragmentRow({ label, row }: { label: string; row: number[] }) {
  return (
    <>
      <span>{label}</span>
      {row.map((value, index) => (
        <i key={index} className={value > 0.85 ? 'qr-best' : ''} style={{ opacity: 0.14 + value * 0.86 }} />
      ))}
    </>
  );
}
