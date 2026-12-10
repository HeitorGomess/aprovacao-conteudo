import { FUNNEL_STAGES, type FunnelStage } from '../features/content-approval/types';

interface FunnelBadgeProps {
  stage?: FunnelStage | null;
  /** Shows the full label ("Topo de funil") instead of the short one ("Topo"). */
  long?: boolean;
}

export default function FunnelBadge({ stage, long = false }: FunnelBadgeProps) {
  const item = FUNNEL_STAGES.find((candidate) => candidate.value === stage);
  if (!item) return null;
  return (
    <span className={`funnel-badge funnel-${item.value}`} title={`${item.label}: ${item.hint}`}>
      {long ? item.label : `${item.short} de funil`}
    </span>
  );
}
