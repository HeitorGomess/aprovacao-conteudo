import type { FormEvent } from 'react';
import type { WorkspaceInstagram } from '../features/connections/useWorkspaceInstagram';
import { formatNumber } from '../features/queue-repost/queueData';
import NetworkIcon, { type NetworkId } from './NetworkIcon';
import FacebookConnectionCard from './FacebookConnectionCard';
import type { WorkspaceFacebook } from '../features/connections/useWorkspaceFacebook';

interface WorkspaceConnectionsProps {
  workspaceName: string;
  instagram: WorkspaceInstagram;
  facebook?: WorkspaceFacebook;
  canManage: boolean;
  /** Smaller header when shown inside another page (Agendar posts). */
  embedded?: boolean;
  onOpenScheduler?: () => void;
}

const TOOLS: Array<[string, string, 'ativo' | 'em breve']> = [
  ['Agendar posts', 'Usa os melhores horários do perfil para programar os conteúdos aprovados e mostra todos os resultados do Instagram.', 'ativo'],
  ['Programar planejados', 'Usa os melhores horários desta conta para programar os conteúdos aprovados.', 'ativo'],
  ['Agendar e publicar do planejamento', 'Publicar direto no Instagram os posts agendados no calendário da empresa.', 'em breve'],
  ['Resultados', 'Métricas do perfil e de cada publicação desta empresa.', 'ativo'],
];

const OTHER_NETWORKS: Array<[NetworkId, string, string]> = [
  ['facebook', 'Facebook', 'Página da empresa'],
  ['tiktok', 'TikTok', 'Conta comercial'],
  ['linkedin', 'LinkedIn', 'Página da empresa'],
];

const LEAD_SOURCES: Array<[NetworkId, string, string, string[]]> = [
  ['zoho', 'Zoho CRM', 'Leads e negócios', ['Novos leads e o campo de origem', 'Status do negócio e vendas', 'Ligação lead ↔ post']],
  ['whatsapp', 'WhatsApp', 'WhatsApp Business', ['Conversas iniciadas pelo link com código', 'Qual post levou à conversa']],
  ['link', 'Link da bio', 'Links com UTM', ['Cliques por link', 'Qual post estava em destaque quando o lead chegou']],
];

export default function WorkspaceConnections({ workspaceName, instagram, facebook, canManage, embedded = false, onOpenScheduler }: WorkspaceConnectionsProps) {
  const { account, loading, error, configured, busy, demo } = instagram;
  const handle = account ? `@${account.username}` : '';

  function submitDemo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('handle');
    void instagram.connect(typeof value === 'string' ? value : '');
  }

  return (
    <section className={`connections${embedded ? ' connections-embedded' : ''}`} aria-label={`Conexões de ${workspaceName}`}>
      {!embedded && (
        <div className="toolbar">
          <div>
            <p className="eyebrow">REDES SOCIAIS DA EMPRESA</p>
            <h2>Conexões de {workspaceName}</h2>
          </div>
        </div>
      )}

      {instagram.notice && (
        <div className={instagram.notice.ok ? 'connections-rule' : 'qr-warn'} role="status">
          <span>{instagram.notice.message}</span>
          <button className="button" onClick={instagram.clearNotice} type="button">Ok</button>
        </div>
      )}

      {facebook?.notice && (
        <div className={facebook.notice.ok ? 'connections-rule' : 'qr-warn'} role="status">
          <span>{facebook.notice.message}</span>
          <button className="button" onClick={facebook.clearNotice} type="button">Ok</button>
        </div>
      )}

      <div className="connections-rule">
        <strong>Cada empresa tem as próprias conexões.</strong>
        <span>
          O Instagram e a Página do Facebook conectados aqui pertencem a <b>{workspaceName}</b> e valem para todas as ferramentas desta empresa.
          Ao trocar de empresa no seletor do topo, você vê e conecta as redes daquela empresa; uma conta nunca aparece em outra empresa.
        </span>
      </div>

      <div className="qr-conns">
        <div className={`qr-conn qr-conn-main${account ? ' is-connected' : ''}`}>
          <header>
            {account?.profilePictureUrl
              ? <img alt="" className="qr-conn-avatar" referrerPolicy="no-referrer" src={account.profilePictureUrl} />
              : <NetworkIcon network="instagram" />}
            <div>
              <h4>Instagram{handle ? ` · ${handle}` : ''}</h4>
              <small>
                {loading ? 'Verificando conexão…'
                  : account ? [`Conta de ${workspaceName}`, account.followers != null ? `${formatNumber(account.followers)} seguidores` : '', account.mediaCount != null ? `${account.mediaCount} posts` : ''].filter(Boolean).join(' · ')
                    : `Nenhuma conta conectada em ${workspaceName}`}
              </small>
            </div>
            <span className={`qr-status ${account ? 'qr-status-publicado' : 'qr-status-recusado'}`}>{loading ? '…' : account ? 'conectado' : 'desconectado'}</span>
          </header>

          {!demo && configured === false && (
            <p className="qr-warn">O app da Meta ainda não foi configurado no servidor. O administrador do sistema precisa concluir a configuração do app da Meta no Supabase.</p>
          )}
          {error && <p className="qr-warn">{error}</p>}

          {canManage && !loading && (account ? (
            <div className="qr-row">
              {!demo && <button className="button" disabled={busy} onClick={() => void instagram.connect()} type="button">Reconectar</button>}
              <button className="button" disabled={busy} onClick={() => void instagram.disconnect()} type="button">Desconectar de {workspaceName}</button>
            </div>
          ) : demo ? (
            <form className="qr-row" onSubmit={submitDemo}>
              <input className="qr-input" name="handle" placeholder="@perfil" aria-label="Perfil do Instagram" required />
              <button className="button button-primary" type="submit">Conectar (demonstração)</button>
            </form>
          ) : (
            <button className="button button-primary qr-connect" disabled={busy || configured === false} onClick={() => void instagram.connect()} type="button">
              {busy ? 'Abrindo o Instagram…' : `Conectar o Instagram de ${workspaceName}`}
            </button>
          ))}
          {!canManage && !account && !loading && <p className="muted">Peça a um administrador ou programador de {workspaceName} para conectar o Instagram.</p>}

          <div className="connections-uses">
            <small>Onde esta conexão é usada</small>
            <ul>
              {TOOLS.map(([title, text, state]) => (
                <li key={title}>
                  <span className={`qr-status ${state === 'ativo' ? 'qr-status-agendado' : 'qr-status-recusado'}`}>{state}</span>
                  <div><b>{title}</b><small>{text}</small></div>
                  {title === 'Agendar posts' && onOpenScheduler && <button className="button" onClick={onOpenScheduler} type="button">Abrir</button>}
                </li>
              ))}
            </ul>
          </div>

          <p className="qr-note">
            {demo
              ? 'Modo demonstração: a conexão é simulada e fica só neste navegador.'
              : 'Login oficial da Meta, para contas profissionais (Empresa ou Criador de conteúdo). O token fica guardado só no servidor e é renovado automaticamente. Uma mesma conta do Instagram só pode estar conectada a uma empresa.'}
            {account?.tokenExpiresAt ? ` Conexão válida até ${new Date(account.tokenExpiresAt).toLocaleDateString('pt-BR')}.` : ''}
          </p>
        </div>

        {facebook && <FacebookConnectionCard workspaceName={workspaceName} facebook={facebook} canManage={canManage} />}

        {OTHER_NETWORKS.filter(([network]) => !(facebook && network === 'facebook')).map(([network, title, subtitle]) => (
          <div key={title} className="qr-conn">
            <header><NetworkIcon network={network} /><div><h4>{title}</h4><small>{subtitle}</small></div><span className="qr-status qr-status-recusado">em breve</span></header>
            <small className="muted">Seguirá a mesma regra: uma conta por empresa, usada por todas as ferramentas dela.</small>
          </div>
        ))}
      </div>

      <h3 className="qr-section-title">CRMs e fontes de leads</h3>
      <div className="qr-conns">
        {LEAD_SOURCES.map(([network, title, subtitle, items]) => (
          <div key={title} className="qr-conn">
            <header><NetworkIcon network={network} /><div><h4>{title}</h4><small>{subtitle}</small></div><span className="qr-status qr-status-recusado">em breve</span></header>
            <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        ))}
      </div>
    </section>
  );
}
