import { NETWORK_PATHS, type NetworkId } from './networkPaths';

export type { NetworkId };

/** Cores oficiais de cada marca, usadas como fundo do quadradinho. */
const BACKGROUNDS: Record<NetworkId, string> = {
  instagram: 'radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285aeb 90%)',
  facebook: '#0866ff',
  tiktok: '#000000',
  linkedin: '#0a66c2',
  whatsapp: '#25d366',
  zoho: '#e42527',
  link: 'var(--primary-bg)',
};

export default function NetworkIcon({ network, size = 38 }: { network: NetworkId; size?: number }) {
  const glyph = Math.round(size * 0.55);
  return (
    <span className="network-icon" aria-hidden="true" style={{ width: size, height: size, background: BACKGROUNDS[network] }}>
      {network === 'link' ? (
        <svg width={glyph} height={glyph} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
      ) : (
        <svg width={glyph} height={glyph} viewBox="0 0 24 24" fill="#fff"><path d={NETWORK_PATHS[network]} /></svg>
      )}
    </span>
  );
}
