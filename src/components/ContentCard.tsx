import { getContentImages, STATUS_LABELS, type Content } from '../features/content-approval/types';
import { getChannelLabel, getContentTypeLabel } from '../features/content-approval/contentLabels';
import { safeExternalUrl } from '../features/content-approval/safeUrl';
import AttachmentImage from './AttachmentImage';
import FunnelBadge from './FunnelBadge';

interface ContentCardProps {
  content: Content;
  onEdit: (content: Content) => void;
}

export default function ContentCard({ content, onEdit }: ContentCardProps) {
  const images = getContentImages(content);
  const link = safeExternalUrl(content.link);
  const lastReview = content.reviewComments?.[content.reviewComments.length - 1];
  return (
    <article
      className="content-card"
      tabIndex={0}
      aria-label={`Editar ${content.title}`}
      onClick={() => onEdit(content)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onEdit(content);
        }
      }}
    >
      <div className="cover">
        {images.length > 0 ? (
          <AttachmentImage
            src={images[0]}
            images={images}
            alt={`Capa de ${content.title}`}
            triggerClassName="cover-image-trigger"
          />
        ) : (
          <div className="cover-placeholder">{getChannelLabel(content.channel) || 'Sem capa'}</div>
        )}
        <time className="date-chip" dateTime={content.date}>
          {new Date(`${content.date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}
        </time>
      </div>
      <div className="card-body">
        <div className="card-heading">
          <h2>{getContentTypeLabel(content.channel, content.format)}</h2>
          <FunnelBadge stage={content.funnelStage} />
        </div>
        <p className="caption-preview">{content.caption || 'Sem legenda'}</p>
        <div className="card-footer">
          <span className={`status-pill status-${content.status}`}>{STATUS_LABELS[content.status]}</span>
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>
              Abrir link ↗
            </a>
          )}
        </div>
        {lastReview && (
          <section className="programmer-feedback" aria-label="Pareceres da revisão">
            <strong>Último parecer · {lastReview.author}</strong>
            <p>{lastReview.comment}</p>
          </section>
        )}
      </div>
    </article>
  );
}
