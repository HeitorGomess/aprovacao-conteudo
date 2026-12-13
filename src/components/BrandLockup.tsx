import type { MouseEvent } from 'react';

interface BrandLockupProps {
  className?: string;
  variant?: 'default' | 'light';
  /** When given, the logo becomes the link to the home page (the planning panel). */
  onHome?: () => void;
}

const ROUTE_PARAMS = ['admin', 'team', 'profile', 'queue', 'connections'];

/** Home URL: the current address without the sub-page parameters, so demo/role flags are kept. */
export function getHomeHref(): string {
  const url = new URL(window.location.href);
  ROUTE_PARAMS.forEach((param) => url.searchParams.delete(param));
  return `${url.pathname}${url.search}`;
}

export default function BrandLockup({ className = '', variant = 'default', onHome }: BrandLockupProps) {
  const classes = ['brand-lockup', `brand-lockup-${variant}`, onHome ? 'brand-lockup-home' : '', className].filter(Boolean).join(' ');
  const content = (
    <>
      <span className="brand-mark" aria-hidden="true">
        <img src={`${import.meta.env.BASE_URL}app-icon.svg`} alt="" />
      </span>
      <span className="brand-copy">
        <span className="brand-name">Space Social</span>
        <span className="brand-tagline">Do planejamento à publicação.</span>
      </span>
    </>
  );

  if (!onHome) return <div className={classes}>{content}</div>;

  function handleClick(event: MouseEvent<HTMLAnchorElement>): void {
    // Ctrl/Cmd/Shift/middle click keep the browser's normal "open in new tab/window".
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onHome?.();
    window.scrollTo({ top: 0 });
  }

  return (
    <a
      aria-label="Space Social: ir para a página inicial"
      className={classes}
      href={getHomeHref()}
      onClick={handleClick}
      title="Página inicial"
    >
      {content}
    </a>
  );
}
