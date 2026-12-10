import {
  getContentImages,
  REVIEW_DECISION_LABELS,
  STATUS_LABELS,
  type Content,
} from '../features/content-approval/types';
import { getChannelLabel, getContentTypeLabel } from '../features/content-approval/contentLabels';
import { safeExternalUrl } from '../features/content-approval/safeUrl';
import AttachmentImage from './AttachmentImage';
import FunnelBadge from './FunnelBadge';

interface ReviewCardProps {
  content: Content;
  onReview?: (content: Content) => void;
}

export default function ReviewCard({ content, onReview }: ReviewCardProps) {
  const images = getContentImages(content);
  const link = safeExternalUrl(content.link);
  const recentComments = [...(content.reviewComments || [])].reverse().slice(0, 2);
  const isInteractive = Boolean(onReview);
  const awaitingReview = content.status === 'revisao';

  return (
    <article
      className={`review-card${isInteractive ? ' review-card-interactive' : ''}`}
      tabIndex={isInteractive ? 0 : undefined}
      aria-label={isInteractive ? `${awaitingReview ? 'Revisar' : 'Abrir parecer de'} ${content.title}` : undefined}
      onClick={isInteractive ? () => onReview?.(content) : undefined}
      onKeyDown={isInteractive ? (event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onReview?.(content);
        }
      } : undefined}
    >
      <div className="review-cover">
        {images.length > 0 ? (
          <AttachmentImage
            src={images[0]}
            images={images}
            alt={`Capa de ${content.title}`}
            triggerClassName="review-cover-image-trigger"
          />
        ) : (
          <div className="cover-placeholder">{getChannelLabel(content.channel) || 'Sem capa'}</div>
        )}
        <time className="date-chip" dateTime={content.date}>
          {new Date(`${content.date}T12:00:00`).toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })}
        </time>
      </div>
      <div className="review-card-body">
        <div className="card-heading">
          <h2>{getContentTypeLabel(content.channel, content.format)}</h2>
          <FunnelBadge stage={content.funnelStage} />
        </div>
        <p className="review-caption">{content.caption || 'Sem legenda'}</p>
        <div className="card-footer">
          <span className={`status-pill status-${content.status}`}>{STATUS_LABELS[content.status]}</span>
          {link && (
            <a href={link} onClick={(event) => event.stopPropagation()} target="_blank" rel="noopener noreferrer">
              Abrir material ↗
            </a>
          )}
        </div>
        {recentComments.length > 0 && (
          <section className="review-feedback" aria-label="Comentários anteriores">
            <strong>Comentários anteriores</strong>
            {recentComments.map((item) => (
              <p key={`${item.at}-${item.author}`}>
                <span>{REVIEW_DECISION_LABELS[item.decision] || item.decision} · {item.author}</span>
                {item.comment}
              </p>
            ))}
          </section>
        )}
        {onReview && (
          <button
            className={`button review-action${awaitingReview ? ' button-primary' : ''}`}
            onClick={(event) => {
              event.stopPropagation();
              onReview(content);
            }}
            type="button"
          >
            {awaitingReview ? 'Revisar' : 'Abrir parecer'}
          </button>
        )}
      </div>
    </article>
  );
}
