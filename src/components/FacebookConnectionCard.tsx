import type { FormEvent } from 'react';
import type { WorkspaceFacebook } from '../features/connections/useWorkspaceFacebook';
import { formatNumber } from '../features/queue-repost/queueData';
import NetworkIcon from './NetworkIcon';

const FACEBOOK_TOOLS: Array<[string, string, 'ativo' | 'em breve']> = [
  ['Programar e publicar na Página', 'Publicar na Página os posts aprovados no planejamento, no melhor horário.', 'em breve'],
  ['Resultados da Página', 'Seguidores, alcance e desempenho de cada publicação da Página.', 'em breve'],
];

interface FacebookConnectionCardProps {
  workspaceName: string;
  facebook: WorkspaceFacebook;
  canManage: boolean;
}

/** Card da Página do Facebook nas Conexões da empresa: uma Página por empresa, usada por todas as ferramentas dela. */
export default function FacebookConnectionCard({ workspaceName, facebook, canManage }: FacebookConnectionCardProps) {
  const { page, loading, error, configured, busy, demo, choices } = facebook;

  function submitDemo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('page');
    void facebook.connect(typeof value === 'string' ? value : '');
  }

  return (
    <div className={`qr-conn qr-conn-main${page ? ' is-connected' : ''}`}>
      <header>
        {page?.pictureUrl
          ? <img alt="" className="qr-conn-avatar" referrerPolicy="no-referrer" src={page.pictureUrl} />
          : <NetworkIcon network="facebook" />}
        <div>
          <h4>Facebook{page ? ` · ${page.name}` : ''}</h4>
          <small>
            {loading ? 'Verificando conexão…'
              : page ? [`Página de ${workspaceName}`, page.category, page.followers != null ? `${formatNumber(page.followers)} seguidores` : ''].filter(Boolean).join(' · ')
                : `Nenhuma Página ligada a ${workspaceName}`}
          </small>
        </div>
        <span className={`qr-status ${page ? 'qr-status-publicado' : 'qr-status-recusado'}`}>{loading ? '…' : page ? 'conectado' : 'desconectado'}</span>
      </header>

      {!demo && configured === false && (
        <p className="qr-warn">O app do Facebook ainda não foi configurado no servidor. O administrador do sistema precisa cadastrar o FACEBOOK_APP_ID e o FACEBOOK_APP_SECRET no Supabase.</p>
      )}
      {error && <p className="qr-warn">{error}</p>}

      {choices && (
        <div className="fb-choices" role="group" aria-label="Escolha a Página">
          <strong>Qual Página é de {workspaceName}?</strong>
          <small className="muted">Você administra mais de uma Página. Escolha a desta empresa; as outras ficam livres para as outras empresas.</small>
          <ul>
            {choices.map((option) => (
              <li key={option.id}>
                {option.pictureUrl
                  ? <img alt="" className="qr-conn-avatar" referrerPolicy="no-referrer" src={option.pictureUrl} />
                  : <NetworkIcon network="facebook" size={32} />}
                <div>
                  <b>{option.name}</b>
                  <small>{[option.category, option.followers != null ? `${formatNumber(option.followers)} seguidores` : '', option.takenByAnotherWorkspace ? 'já ligada a outra empresa' : ''].filter(Boolean).join(' · ')}</small>
                </div>
                <button className="button button-primary" disabled={busy || option.takenByAnotherWorkspace} onClick={() => void facebook.choose(option.id)} type="button">Ligar</button>
              </li>
            ))}
          </ul>
          <button className="button" onClick={facebook.cancelChoice} type="button">Cancelar</button>
        </div>
      )}

      {canManage && !loading && !choices && (page ? (
        <div className="qr-row">
          {page.link && <a className="button" href={page.link} rel="noreferrer" target="_blank">Ver Página</a>}
          {!demo && <button className="button" disabled={busy} onClick={() => void facebook.connect()} type="button">Trocar Página</button>}
          <button className="button" disabled={busy} onClick={() => void facebook.disconnect()} type="button">Desconectar de {workspaceName}</button>
        </div>
      ) : demo ? (
        <form className="qr-row" onSubmit={submitDemo}>
          <input className="qr-input" name="page" placeholder="Nome da Página" aria-label="Nome da Página do Facebook" required />
          <button className="button button-primary" type="submit">Conectar (demonstração)</button>
        </form>
      ) : (
        <button className="button button-primary qr-connect fb-connect" disabled={busy || configured === false} onClick={() => void facebook.connect()} type="button">
          {busy ? 'Abrindo o Facebook…' : `Conectar a Página de ${workspaceName}`}
        </button>
      ))}
      {!canManage && !page && !loading && <p className="muted">Peça a um administrador ou programador de {workspaceName} para conectar o Facebook.</p>}

      <div className="connections-uses">
        <small>Onde esta conexão é usada</small>
        <ul>
          {FACEBOOK_TOOLS.map(([title, text, state]) => (
            <li key={title}>
              <span className={`qr-status ${state === 'ativo' ? 'qr-status-agendado' : 'qr-status-recusado'}`}>{state}</span>
              <div><b>{title}</b><small>{text}</small></div>
            </li>
          ))}
        </ul>
      </div>

      <p className="qr-note">
        {demo
          ? 'Modo demonstração: a conexão é simulada e fica só neste navegador.'
          : 'Login oficial do Facebook. Você escolhe qual Página liga a esta empresa; o token da Página fica guardado só no servidor. Uma mesma Página só pode estar ligada a uma empresa.'}
      </p>
    </div>
  );
}
