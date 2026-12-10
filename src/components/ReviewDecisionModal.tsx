import { useRef, useState } from 'react';
import {
  getContentImages,
  isReviewDecision,
  REVIEW_DECISION_LABELS,
  STATUS_LABELS,
  type Content,
  type ReviewDecision,
} from '../features/content-approval/types';
import { getChannelLabel } from '../features/content-approval/contentLabels';
import { safeExternalUrl } from '../features/content-approval/safeUrl';
import AttachmentImage from './AttachmentImage';
import FunnelBadge from './FunnelBadge';
import { useDialog } from './useDialog';

interface ReviewDecisionModalProps {
  content: Content;
  onClose: () => void;
  onSubmit: (status: ReviewDecision, comment: string) => Promise<void>;
  onUndo: () => Promise<void>;
}

const UNDO_LABELS: Record<ReviewDecision, string> = {
  aprovado: 'Desfazer aprovação',
  ajustes: 'Desfazer devolução para ajustes',
  reprovado: 'Desfazer reprovação',
};

function getErrorMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'object' && reason !== null && 'message' in reason && typeof reason.message === 'string') {
    return reason.message;
  }
  return 'Não foi possível registrar a revisão. Tente novamente.';
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ReviewDecisionModal({ content, onClose, onSubmit, onUndo }: ReviewDecisionModalProps) {
  const images = getContentImages(content);
  const link = safeExternalUrl(content.link);
  const [comment, setComment] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useDialog<HTMLElement>(onClose, !pending);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const awaitingReview = content.status === 'revisao';
  const decided = isReviewDecision(content.status) ? content.status : null;
  const lastDecision = decided
    ? [...content.history].reverse().find((change) => change.status === decided)
    : undefined;
  const reviewComments = [...(content.reviewComments || [])].reverse();

  async function submit(status: ReviewDecision) {
    const trimmedComment = comment.trim();
    if (status !== 'aprovado' && !trimmedComment) {
      setError(status === 'reprovado'
        ? 'Explique por que a publicação foi reprovada antes de enviar.'
        : 'Descreva o que precisa ser alterado antes de devolver a publicação.');
      commentRef.current?.focus();
      return;
    }
    if (status === 'reprovado' && !window.confirm('Reprovar esta publicação? Ela sai da fila de revisão até ser reenviada.')) return;

    setPending(true);
    setError('');
    try {
      await onSubmit(status, trimmedComment);
    } catch (reason) {
      setError(getErrorMessage(reason));
      setPending(false);
    }
  }

  async function undo() {
    if (!decided || !window.confirm(`${UNDO_LABELS[decided]}? A publicação volta para "Em revisão" e a decisão fica registrada no histórico.`)) return;
    setPending(true);
    setError('');
    try {
      await onUndo();
      setComment('');
    } catch (reason) {
      setError(getErrorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !pending && onClose()}>
      <section className="review-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="review-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">PARECER DA PUBLICAÇÃO</p>
            <h2 id="review-title">{content.title}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Fechar" disabled={pending} onClick={onClose}>×</button>
        </header>
        <form className="review-form" onSubmit={(event) => event.preventDefault()}>
          <div className="review-modal-body">
            <div className="review-detail">
              {images.length > 0 ? (
                <AttachmentImage
                  src={images[0]}
                  images={images}
                  alt={`Imagem da publicação: ${content.title}`}
                  imageClassName="review-detail-image"
                  triggerClassName="review-detail-image-trigger"
                />
              ) : (
                <div className="review-detail-placeholder">{getChannelLabel(content.channel) || 'Sem imagem'}</div>
              )}
              <div className="review-detail-meta">
                <span className={`status-pill status-${content.status}`}>{STATUS_LABELS[content.status]}</span>
                <FunnelBadge stage={content.funnelStage} long />
                <span>{getChannelLabel(content.channel)}</span>
                <span>{content.format}</span>
                <span>{new Date(`${content.date}T12:00:00`).toLocaleDateString('pt-BR', {
                  day: '2-digit',
                  month: 'long',
                  year: 'numeric',
                })}</span>
              </div>
              <h3>{content.title}</h3>
              <p className="review-detail-caption">{content.caption || 'Nenhum texto de publicação informado.'}</p>
              {content.note && (
                <div className="review-detail-note">
                  <strong>Observação</strong>
                  <p>{content.note}</p>
                </div>
              )}
              {link && (
                <a className="button review-detail-link" href={link} target="_blank" rel="noopener noreferrer">
                  Abrir link da publicação ↗
                </a>
              )}
            </div>

            {decided && (
              <div className={`review-decision-banner status-${decided}`} role="status">
                <strong>{REVIEW_DECISION_LABELS[decided]}</strong>
                <span>
                  {lastDecision?.author ? `por ${lastDecision.author}` : 'Decisão registrada'}
                  {lastDecision?.at ? ` em ${formatDateTime(lastDecision.at)}` : ''}
                </span>
                <p>Para mudar a decisão, desfaça-a: a publicação volta para "Em revisão" e você pode decidir de novo.</p>
              </div>
            )}

            {awaitingReview && (
              <>
                {error ? (
                  <p className="form-error" id="review-error" role="alert">{error}</p>
                ) : (
                  <p className="muted">O comentário é opcional para aprovar e obrigatório para devolver para ajustes ou reprovar.</p>
                )}
                <label>
                  Comentário
                  <textarea
                    ref={commentRef}
                    aria-invalid={Boolean(error) || undefined}
                    aria-describedby={error ? 'review-error' : undefined}
                    autoFocus
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    maxLength={2000}
                    rows={5}
                    placeholder="Para ajustes ou reprovação, explique o motivo…"
                  />
                </label>
              </>
            )}

            {!awaitingReview && error && <p className="form-error" role="alert">{error}</p>}

            {!awaitingReview && !decided && (
              <p className="muted">Esta publicação não está aguardando revisão.</p>
            )}

            {reviewComments.length > 0 && (
              <section className="review-history" aria-label="Pareceres anteriores">
                <strong>Pareceres anteriores</strong>
                <ul>
                  {reviewComments.map((item, index) => (
                    <li key={`${item.at}-${index}`}>
                      <span className={`status-pill status-${item.decision}`}>{REVIEW_DECISION_LABELS[item.decision] || item.decision}</span>
                      <span className="muted">{item.author} · {formatDateTime(item.at)}</span>
                      <p>{item.comment}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          <footer className="review-modal-footer">
            {awaitingReview ? (
              <>
                <button className="button button-danger review-reject" disabled={pending} onClick={() => void submit('reprovado')} type="button">
                  Reprovar
                </button>
                <button className="button" disabled={pending} onClick={() => void submit('ajustes')} type="button">
                  Devolver para ajustes
                </button>
                <button className="button button-primary" disabled={pending} onClick={() => void submit('aprovado')} type="button">
                  {pending ? 'Enviando…' : 'Aprovar publicação'}
                </button>
              </>
            ) : (
              <>
                <button className="button" disabled={pending} onClick={onClose} type="button">Fechar</button>
                {decided && (
                  <button className="button button-primary" disabled={pending} onClick={() => void undo()} type="button">
                    {pending ? 'Desfazendo…' : UNDO_LABELS[decided]}
                  </button>
                )}
              </>
            )}
          </footer>
        </form>
      </section>
    </div>
  );
}
