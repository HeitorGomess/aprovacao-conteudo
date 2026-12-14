import { useCallback, useEffect, useState } from 'react';
import {
  disconnectInstagram,
  getInstagramAccount,
  isInstagramConfigured,
  startInstagramConnect,
  type InstagramAccount,
} from '../queue-repost/instagramService';

/**
 * Regra das conexões: cada empresa (workspace) tem as próprias redes sociais conectadas.
 * O Instagram conectado numa empresa vale para todas as ferramentas dela (Agendar posts,
 * programação e agendamento dos posts do planejamento, resultados) e nunca aparece em outra empresa.
 */
export interface WorkspaceInstagram {
  workspaceId: string;
  demo: boolean;
  account: InstagramAccount | null;
  loading: boolean;
  error: string;
  configured: boolean | null;
  busy: boolean;
  /** Real mode: sends the browser to Instagram's login. Demo: connects the typed @handle. */
  connect: (demoHandle?: string) => Promise<void>;
  disconnect: () => Promise<void>;
  reload: () => void;
  /** Result of the last return from Instagram's login (?instagram=conectado|erro), shown once. */
  notice: { ok: boolean; message: string } | null;
  clearNotice: () => void;
}

function readReturnNotice(): { ok: boolean; message: string } | null {
  const url = new URL(window.location.href);
  const status = url.searchParams.get('instagram');
  if (!status) return null;
  const message = url.searchParams.get('instagram_msg');
  url.searchParams.delete('instagram');
  url.searchParams.delete('instagram_msg');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  return status === 'conectado'
    ? { ok: true, message: 'Instagram conectado a esta empresa. Ele já vale para todas as ferramentas dela.' }
    : { ok: false, message: message || 'Não foi possível conectar o Instagram.' };
}

function demoKey(workspaceId: string): string {
  return `connections:${workspaceId}:instagram`;
}

function demoAccount(workspaceId: string, username: string): InstagramAccount {
  return {
    workspaceId,
    username,
    name: '',
    accountType: 'BUSINESS',
    profilePictureUrl: '',
    followers: null,
    mediaCount: null,
    connectedAt: new Date().toISOString(),
    tokenExpiresAt: null,
  };
}

function readDemo(workspaceId: string): InstagramAccount | null {
  try {
    const raw = window.localStorage.getItem(demoKey(workspaceId));
    // Só a empresa de demonstração já vem conectada; empresas novas começam sem conexão (cada uma conecta a sua).
    if (raw === null) return workspaceId === 'demo-workspace' ? demoAccount(workspaceId, 'perfil.demo') : null;
    return raw ? JSON.parse(raw) as InstagramAccount : null;
  } catch {
    return null;
  }
}

function writeDemo(workspaceId: string, account: InstagramAccount | null): void {
  try { window.localStorage.setItem(demoKey(workspaceId), account ? JSON.stringify(account) : ''); } catch { /* memory only */ }
}

export function useWorkspaceInstagram(workspaceId: string, demoMode: boolean): WorkspaceInstagram {
  const [account, setAccount] = useState<InstagramAccount | null>(null);
  const [loading, setLoading] = useState(Boolean(workspaceId));
  const [error, setError] = useState('');
  const [configured, setConfigured] = useState<boolean | null>(demoMode ? true : null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(() => readReturnNotice());

  useEffect(() => {
    setAccount(null);
    setError('');
    if (!workspaceId) { setLoading(false); return undefined; }
    if (demoMode) {
      setAccount(readDemo(workspaceId));
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    getInstagramAccount(workspaceId)
      .then((value) => { if (active) setAccount(value); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível verificar a conexão.'); })
      .finally(() => { if (active) setLoading(false); });
    isInstagramConfigured()
      .then((value) => { if (active) setConfigured(value); })
      .catch(() => { if (active) setConfigured(null); });
    return () => { active = false; };
  }, [workspaceId, demoMode, version]);

  const connect = useCallback(async (demoHandle?: string) => {
    setError('');
    if (demoMode) {
      const username = (demoHandle || '').trim().replace(/^@/, '');
      if (!username) return;
      const next = demoAccount(workspaceId, username);
      writeDemo(workspaceId, next);
      setAccount(next);
      return;
    }
    setBusy(true);
    try {
      await startInstagramConnect(workspaceId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível iniciar a conexão.');
      setBusy(false);
    }
  }, [demoMode, workspaceId]);

  const disconnect = useCallback(async () => {
    setError('');
    if (demoMode) {
      writeDemo(workspaceId, null);
      setAccount(null);
      return;
    }
    setBusy(true);
    try {
      await disconnectInstagram(workspaceId);
      setAccount(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível desconectar.');
    } finally {
      setBusy(false);
    }
  }, [demoMode, workspaceId]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const clearNotice = useCallback(() => setNotice(null), []);

  return { workspaceId, demo: demoMode, account, loading, error, configured, busy, connect, disconnect, reload, notice, clearNotice };
}
