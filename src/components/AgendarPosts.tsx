import { useEffect, useMemo, useState } from 'react';
import AttachmentImage from './AttachmentImage';
import FunnelBadge from './FunnelBadge';
import InstagramResults from './InstagramResults';
import WorkspaceConnections from './WorkspaceConnections';
import { getHomeHref } from './BrandLockup';
import { getContentImages, type Content } from '../features/content-approval/types';
import { getChannelLabel } from '../features/content-approval/contentLabels';
import { fetchApprovedContents, prepareInstagramImages, saveContent } from '../features/content-approval/contentService';
import { BEST_TIMES, WEEKDAY_NAMES, bestTimesFor, demoInsights, isoDateOffset } from '../features/queue-repost/queueData';
import { getInstagramInsights, publishToInstagram, type InstagramInsights } from '../features/queue-repost/instagramService';
import type { WorkspaceInstagram } from '../features/connections/useWorkspaceInstagram';
import type { WorkspaceFacebook } from '../features/connections/useWorkspaceFacebook';

type Tab = 'programar' | 'resultados' | 'conexoes';
type Draft = { date: string; time: string };

const TABS: Array<[Tab, string]> = [
  ['programar', 'Programar planejados'],
  ['resultados', 'Resultados'],
  ['conexoes', 'Conexões'],
];
const AUTO_REFRESH_MINUTES = 30;

interface AgendarPostsProps {
  demoMode: boolean;
  workspaceId: string;
  workspaceName: string;
  /** Contents already loaded by the planning (used as is in demo mode). */
  contents: Content[];
  canEdit: boolean;
  onOpenPlanning: () => void;
  onContentSaved: (content: Content) => void;
  /** A conexão do Instagram é da empresa (workspace): vem do App e vale para todas as ferramentas. */
  instagram: WorkspaceInstagram;
  facebook?: WorkspaceFacebook;
}

function longDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  const text = date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export default function AgendarPosts({ demoMode, workspaceId, workspaceName, contents, canEdit, onOpenPlanning, onContentSaved, instagram, facebook }: AgendarPostsProps) {
  const [tab, setTab] = useState<Tab>('programar');
  const today = isoDateOffset(0);
  const [approved, setApproved] = useState<Content[]>([]);
  const [listLoading, setListLoading] = useState(!demoMode);
  const [listError, setListError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState('');
  const [confirming, setConfirming] = useState('');
  const [publishing, setPublishing] = useState('');

  const igAccount = instagram.account;
  const handle = demoMode ? '@perfil.exemplo' : igAccount ? `@${igAccount.username}` : '';
  const [insights, setInsights] = useState<InstagramInsights | null>(() => (demoMode ? demoInsights() : null));
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState('');

  /* ---------- Aprovados do planejamento ---------- */
  async function loadApproved() {
    if (demoMode) return;
    setListLoading(true);
    setListError('');
    try {
      setApproved(await fetchApprovedContents(workspaceId, today));
    } catch (reason) {
      setListError(reason instanceof Error ? reason.message : 'Não foi possível carregar os conteúdos aprovados.');
    } finally {
      setListLoading(false);
    }
  }

  useEffect(() => {
    setDrafts({});
    setRowErrors({});
    void loadApproved();
  }, [workspaceId, demoMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quando o planejamento muda (aprovação nova, data trocada), a lista acompanha.
  const contentsKey = contents.map((content) => `${content.id}:${content.status}:${content.date}:${content.updatedAt}`).join('|');
  useEffect(() => {
    if (!demoMode && contentsKey) void loadApproved();
  }, [contentsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const source = demoMode ? contents : approved;
  const list = useMemo(
    () => source
      .filter((content) => content.status === 'aprovado' && content.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.scheduledTime || '99').localeCompare(b.scheduledTime || '99') || a.title.localeCompare(b.title)),
    [source, today],
  );
  const groups = useMemo(() => {
    const byDay = new Map<string, Content[]>();
    list.forEach((content) => byDay.set(content.date, [...(byDay.get(content.date) || []), content]));
    return Array.from(byDay.entries());
  }, [list]);
  const scheduledCount = list.filter((content) => content.scheduledTime || content.publishedAt).length;

  /* ---------- Insights do Instagram ---------- */
  async function loadInsights(force = false) {
    if (demoMode) {
      setInsights(demoInsights());
      return;
    }
    setInsightsLoading(true);
    setInsightsError('');
    try {
      setInsights(await getInstagramInsights(workspaceId, force));
    } catch (reason) {
      setInsightsError(reason instanceof Error ? reason.message : 'Não foi possível ler os dados do Instagram.');
    } finally {
      setInsightsLoading(false);
    }
  }

  const igAccountKey = igAccount ? `${igAccount.workspaceId}:${igAccount.username}` : '';
  useEffect(() => {
    if (demoMode) return undefined;
    setInsights(null);
    setInsightsError('');
    if (!igAccountKey) return undefined;
    void loadInsights();
    // Atualização automática: a cada 30 min, e ao voltar para a aba depois desse tempo.
    const timer = window.setInterval(() => void loadInsights(), AUTO_REFRESH_MINUTES * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [demoMode, igAccountKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (demoMode || !igAccountKey) return undefined;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const age = insights ? Date.now() - new Date(insights.fetchedAt).getTime() : Infinity;
      if (age > AUTO_REFRESH_MINUTES * 60 * 1000 && !insightsLoading) void loadInsights();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [demoMode, igAccountKey, insights, insightsLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Volta do login do Instagram: o aviso é lido pela conexão da empresa e mostrado aqui.
    const notice = instagram.notice;
    if (!notice) return;
    instagram.clearNotice();
    setToast(notice.ok ? 'Instagram conectado! Lendo os dados do perfil…' : notice.message);
    setTab(notice.ok ? 'resultados' : 'conexoes');
  }, [instagram.notice]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (facebook?.choices || facebook?.notice) setTab('conexoes');
  }, [facebook?.choices, facebook?.notice]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /* ---------- Programar ---------- */
  const realTimes = !demoMode && insights ? insights.bestTimes.map((times, index) => (times.length ? times : BEST_TIMES[index])) : null;
  const timesForDate = (dateIso: string) => (realTimes ? realTimes[new Date(`${dateIso}T12:00:00`).getDay()] : bestTimesFor(dateIso));
  const draftOf = (content: Content): Draft => drafts[content.id] || { date: content.date, time: content.scheduledTime || '' };
  const setDraft = (content: Content, patch: Partial<Draft>) => setDrafts((current) => ({ ...current, [content.id]: { ...draftOf(content), ...patch } }));

  async function persist(content: Content, next: Content, message: string) {
    setSaving((current) => ({ ...current, [content.id]: true }));
    setRowErrors((current) => ({ ...current, [content.id]: '' }));
    try {
      const saved = demoMode ? next : await saveContent(workspaceId, next, content);
      setApproved((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      setDrafts((current) => { const copy = { ...current }; delete copy[content.id]; return copy; });
      onContentSaved(saved);
      setToast(message);
    } catch (reason) {
      setRowErrors((current) => ({ ...current, [content.id]: reason instanceof Error ? reason.message : 'Não foi possível salvar.' }));
    } finally {
      setSaving((current) => ({ ...current, [content.id]: false }));
    }
  }

  function schedule(content: Content) {
    const draft = draftOf(content);
    if (!draft.date || !draft.time) {
      setRowErrors((current) => ({ ...current, [content.id]: 'Escolha o dia e a hora.' }));
      return;
    }
    if (draft.date < today) {
      setRowErrors((current) => ({ ...current, [content.id]: 'Escolha um dia de hoje em diante.' }));
      return;
    }
    const next: Content = { ...content, date: draft.date, scheduledTime: draft.time, updatedAt: new Date().toISOString() };
    const day = new Date(`${draft.date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    void persist(content, next, `“${content.title}” programado para ${day} às ${draft.time}`);
  }

  function unschedule(content: Content) {
    const next: Content = { ...content, scheduledTime: undefined, updatedAt: new Date().toISOString() };
    delete next.scheduledTime;
    void persist(content, next, 'Programação cancelada');
  }

  async function publishNow(content: Content) {
    setConfirming('');
    setPublishing(content.id);
    setRowErrors((current) => ({ ...current, [content.id]: '' }));
    try {
      let publishedAt = new Date().toISOString();
      let permalink = '';
      if (!demoMode) {
        const paths = await prepareInstagramImages(workspaceId, content);
        const result = await publishToInstagram(workspaceId, paths, content.caption || '');
        publishedAt = result.publishedAt;
        permalink = result.permalink;
      }
      const next: Content = { ...content, publishedAt, updatedAt: new Date().toISOString() };
      if (permalink) next.instagramPermalink = permalink;
      // O post já está no Instagram: mesmo que salvar a marca falhe, a tela mostra que ele saiu.
      try {
        const saved = demoMode ? next : await saveContent(workspaceId, next, content);
        setApproved((current) => current.map((item) => (item.id === saved.id ? saved : item)));
        onContentSaved(saved);
      } catch {
        setApproved((current) => current.map((item) => (item.id === next.id ? next : item)));
      }
      setToast(demoMode ? 'Demonstração: nada foi publicado de verdade.' : `“${content.title}” publicado no Instagram!`);
      if (!demoMode) void loadInsights(true);
    } catch (reason) {
      setRowErrors((current) => ({ ...current, [content.id]: reason instanceof Error ? reason.message : 'Não foi possível publicar.' }));
    } finally {
      setPublishing('');
    }
  }

  function renderSchedule() {
    if (listLoading && !list.length) return <div className="qr-empty"><strong>Carregando os conteúdos aprovados…</strong></div>;
    return (
      <>
        <div className="qr-stats">
          <div className="qr-stat"><small>Aprovados</small><b>{list.length}</b><span className="qr-stat-hint">de hoje em diante</span></div>
          <div className="qr-stat qr-stat-accent"><small>Programados</small><b>{scheduledCount}</b><span className="qr-stat-hint">com dia e hora</span></div>
          <div className={`qr-stat${list.length - scheduledCount ? ' qr-stat-warn' : ''}`}><small>Falta programar</small><b>{list.length - scheduledCount}</b><span className="qr-stat-hint">{list.length - scheduledCount ? 'escolha a hora de cada um' : 'tudo programado ✓'}</span></div>
        </div>
        {listError && (
          <div className="qr-empty">
            <strong>Não foi possível carregar os aprovados</strong>
            <p className="muted">{listError}</p>
            <button className="button" onClick={() => void loadApproved()} type="button">Tentar de novo</button>
          </div>
        )}
        {!listError && !list.length && (
          <div className="qr-empty">
            <strong>Nenhum conteúdo aprovado para os próximos dias</strong>
            <p className="muted">Quando um conteúdo do planejamento for aprovado, ele aparece aqui, no dia dele, pronto para você escolher a hora.</p>
            <button className="button" onClick={onOpenPlanning} type="button">Abrir planejamento</button>
          </div>
        )}
        <div className="ap-days">
          {groups.map(([date, items]) => (
            <section key={date} className="ap-day" aria-label={longDate(date)}>
              <header className="ap-day-head">
                <h3>{longDate(date)}</h3>
                <span className="muted">{date === today ? 'Hoje · ' : ''}{items.length} {items.length === 1 ? 'conteúdo' : 'conteúdos'}</span>
              </header>
              {items.map((content) => {
                const draft = draftOf(content);
                const images = getContentImages(content);
                const suggestions = timesForDate(draft.date || content.date);
                const changed = draft.date !== content.date || draft.time !== (content.scheduledTime || '');
                const busy = Boolean(saving[content.id]) || publishing === content.id;
                const canPublish = demoMode || (Boolean(igAccount) && images.length > 0);
                const publishHint = demoMode ? '' : !igAccount ? 'Conecte o Instagram em Conexões para publicar.' : !images.length ? 'Adicione uma imagem ao conteúdo para publicar.' : '';
                return (
                  <article key={content.id} className={`ap-item${content.scheduledTime || content.publishedAt ? ' is-scheduled' : ''}`}>
                    <div className="ap-cover">
                      {images.length ? <AttachmentImage alt={`Capa de ${content.title}`} images={images} src={images[0]} triggerClassName="cover-image-trigger" /> : <span>{getChannelLabel(content.channel) || 'Sem capa'}</span>}
                    </div>
                    <div className="ap-info">
                      <div className="qr-tags">
                        {content.funnelStage && <FunnelBadge stage={content.funnelStage} />}
                        <span className="qr-tag">{[getChannelLabel(content.channel), content.format].filter(Boolean).join(' · ') || 'Conteúdo'}</span>
                      </div>
                      <b className="ap-title">{content.title}</b>
                      {content.caption && <span className="ap-caption">{content.caption}</span>}
                      {content.publishedAt ? (
                        <span className="qr-status ap-status qr-status-publicado">
                          Publicado no Instagram · {new Date(content.publishedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      ) : (
                        <span className={`qr-status ap-status ${content.scheduledTime ? 'qr-status-agendado' : 'qr-status-pendente'}`}>
                          {content.scheduledTime ? `Programado · ${new Date(`${content.date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${content.scheduledTime}` : 'Sem hora definida'}
                        </span>
                      )}
                      {content.instagramPermalink && <a className="ap-link" href={content.instagramPermalink} rel="noreferrer" target="_blank">Ver no Instagram ↗</a>}
                    </div>
                    <div className="ap-when">
                      <div className="ap-fields">
                        <label>Dia<input disabled={!canEdit || busy || Boolean(content.publishedAt)} min={today} onChange={(event) => setDraft(content, { date: event.target.value })} type="date" value={draft.date} /></label>
                        <label>Hora<input disabled={!canEdit || busy || Boolean(content.publishedAt)} onChange={(event) => setDraft(content, { time: event.target.value })} step={300} type="time" value={draft.time} /></label>
                      </div>
                      <div className="ap-suggest" role="group" aria-label={`Melhores horários para ${content.title}`}>
                        <small>Melhores horários de {WEEKDAY_NAMES[new Date(`${draft.date || content.date}T12:00:00`).getDay()]}:</small>
                        {suggestions.map((time) => (
                          <button key={time} aria-pressed={draft.time === time} className="qr-chip" disabled={!canEdit || busy || Boolean(content.publishedAt)} onClick={() => setDraft(content, { time })} type="button">{time}</button>
                        ))}
                      </div>
                      {canEdit && !content.publishedAt && (confirming === content.id ? (
                        <div className="ap-confirm" role="group" aria-label="Confirmar publicação">
                          <span>Publicar agora em <b>{handle}</b>?</span>
                          <div className="ap-actions">
                            <button className="button" onClick={() => setConfirming('')} type="button">Cancelar</button>
                            <button className="button button-primary" onClick={() => void publishNow(content)} type="button">Sim, publicar</button>
                          </div>
                        </div>
                      ) : (
                        <div className="ap-actions">
                          {content.scheduledTime && !changed ? (
                            <button className="button" disabled={busy} onClick={() => unschedule(content)} type="button">Cancelar programação</button>
                          ) : (
                            <button className="button button-primary" disabled={busy || !draft.time} onClick={() => schedule(content)} type="button">
                              {saving[content.id] ? 'Salvando…' : content.scheduledTime ? 'Salvar alteração' : draft.time ? `Programar às ${draft.time}` : 'Programar'}
                            </button>
                          )}
                          <button className="button ap-publish" disabled={busy || !canPublish} onClick={() => setConfirming(content.id)} title={publishHint || undefined} type="button">
                            {publishing === content.id ? 'Publicando…' : 'Publicar'}
                          </button>
                        </div>
                      ))}
                      {canEdit && !content.publishedAt && publishHint && <small className="muted">{publishHint}</small>}
                      {rowErrors[content.id] && <p className="form-error" role="alert">{rowErrors[content.id]}</p>}
                    </div>
                  </article>
                );
              })}
            </section>
          ))}
        </div>
        {list.length > 0 && (
          <p className="qr-note">O dia e a hora ficam salvos no planejamento e toda a equipe vê. O botão Publicar envia na hora para o Instagram; a publicação automática no horário programado ainda não está ligada.</p>
        )}
      </>
    );
  }

  function renderResults() {
    if (!demoMode && !instagram.loading && !igAccount) {
      return (
        <div className="qr-empty">
          <strong>Conecte o Instagram para ver os resultados</strong>
          <p className="muted">Os resultados vêm direto do perfil do Instagram de {workspaceName}.</p>
          <button className="button button-primary" onClick={() => setTab('conexoes')} type="button">Ir para Conexões</button>
        </div>
      );
    }
    if (!insights) {
      return (
        <div className="qr-empty">
          {insightsError ? (
            <>
              <strong>Não foi possível ler o Instagram</strong>
              <p className="muted">{insightsError}</p>
              <button className="button button-primary" onClick={() => void loadInsights(true)} type="button">Tentar de novo</button>
            </>
          ) : (
            <>
              <strong>Lendo os dados de {handle || 'Instagram'}…</strong>
              <p className="muted">Na primeira vez pode levar até um minuto.</p>
            </>
          )}
        </div>
      );
    }
    return (
      <>
        {insightsError && <p className="form-error" role="alert">Última atualização falhou: {insightsError}</p>}
        <InstagramResults autoRefreshMinutes={AUTO_REFRESH_MINUTES} demo={demoMode} handle={handle} insights={insights} loading={insightsLoading} onRefresh={() => void loadInsights(true)} />
      </>
    );
  }

  return (
    <section className="queue-repost agendar-posts" aria-label="Agendar posts">
      <nav className="breadcrumb" aria-label="Você está em">
        <a href={getHomeHref()} onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onOpenPlanning();
          window.scrollTo({ top: 0 });
        }}>← Planejamento</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Agendar posts</span>
      </nav>
      <div className="toolbar">
        <div>
          <p className="eyebrow">PROGRAMAÇÃO DOS CONTEÚDOS APROVADOS</p>
          <h2>Agendar posts</h2>
          <p className="muted qr-lead">{handle ? <>Instagram <b>{handle}</b> · {workspaceName}</> : <>Instagram não conectado · {workspaceName}</>}</p>
        </div>
        {demoMode && <span className="qr-sample">Demonstração · dados de exemplo</span>}
      </div>
      <nav className="qr-tabs" aria-label="Seções de Agendar posts">
        {TABS.map(([value, label]) => (
          <button key={value} aria-current={tab === value ? 'page' : undefined} onClick={() => setTab(value)} type="button">
            {label}
            {value === 'programar' && list.length - scheduledCount > 0 && <span className="qr-badge">{list.length - scheduledCount}</span>}
          </button>
        ))}
      </nav>
      {tab === 'programar' && renderSchedule()}
      {tab === 'resultados' && renderResults()}
      {tab === 'conexoes' && <WorkspaceConnections workspaceName={workspaceName} instagram={instagram} facebook={facebook} canManage={canEdit} embedded />}
      {toast && <div className="qr-toast" role="status"><span>{toast}</span></div>}
    </section>
  );
}
