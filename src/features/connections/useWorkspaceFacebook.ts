import { useCallback, useEffect, useState } from 'react';
import {
  disconnectFacebook,
  getFacebookChoices,
  getFacebookPage,
  isFacebookConfigured,
  selectFacebookPage,
  startFacebookConnect,
  type FacebookPage,
  type FacebookPageOption,
} from './facebookService';

/**
 * Regra das conexões, igual ao Instagram: cada empresa (workspace) liga UMA Página do Facebook,
 * usada por todas as ferramentas dela, e uma Página nunca aparece em outra empresa.
 */
export interface WorkspaceFacebook {
  workspaceId: string;
  demo: boolean;
  page: FacebookPage | null;
  loading: boolean;
  error: string;
  configured: boolean | null;
  busy: boolean;
  /** Pages to choose from after the login (more than one Page managed). */
  choices: FacebookPageOption[] | null;
  connect: (demoName?: string) => Promise<void>;
  choose: (pageId: string) => Promise<void>;
  cancelChoice: () => void;
  disconnect: () => Promise<void>;
  reload: () => void;
  notice: { ok: boolean; message: string } | null;
  clearNotice: () => void;
}

type ReturnState = { notice: { ok: boolean; message: string } | null; choiceId: string };

function readReturn(): ReturnState {
  const url = new URL(window.location.href);
  const status = url.searchParams.get('facebook');
  if (!status) return { notice: null, choiceId: '' };
  const message = url.searchParams.get('facebook_msg');
  const choiceId = url.searchParams.get('facebook_choice') || '';
  ['facebook', 'facebook_msg', 'facebook_choice'].forEach((param) => url.searchParams.delete(param));
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  if (status === 'conectado') return { notice: { ok: true, message: 'Página do Facebook ligada a esta empresa. Ela já vale para todas as ferramentas dela.' }, choiceId: '' };
  if (status === 'escolher') return { notice: null, choiceId };
  return { notice: { ok: false, message: message || 'Não foi possível conectar o Facebook.' }, choiceId: '' };
}

function demoKey(workspaceId: string): string {
  return `connections:${workspaceId}:facebook`;
}

function demoPage(workspaceId: string, name: string): FacebookPage {
  return { workspaceId, pageId: `demo-${name}`, name, category: 'Empresa', pictureUrl: '', link: '', followers: null, connectedAt: new Date().toISOString() };
}

function readDemo(workspaceId: string): FacebookPage | null {
  try {
    const raw = window.localStorage.getItem(demoKey(workspaceId));
    return raw ? JSON.parse(raw) as FacebookPage : null;
  } catch {
    return null;
  }
}

function writeDemo(workspaceId: string, page: FacebookPage | null): void {
  try { window.localStorage.setItem(demoKey(workspaceId), page ? JSON.stringify(page) : ''); } catch { /* memory only */ }
}

export function useWorkspaceFacebook(workspaceId: string, demoMode: boolean): WorkspaceFacebook {
  const [initial] = useState<ReturnState>(() => readReturn());
  const [page, setPage] = useState<FacebookPage | null>(null);
  const [loading, setLoading] = useState(Boolean(workspaceId));
  const [error, setError] = useState('');
  const [configured, setConfigured] = useState<boolean | null>(demoMode ? true : null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState(initial.notice);
  const [choiceId, setChoiceId] = useState(initial.choiceId);
  const [choices, setChoices] = useState<FacebookPageOption[] | null>(null);

  useEffect(() => {
    setPage(null);
    setError('');
    if (!workspaceId) { setLoading(false); return undefined; }
    if (demoMode) {
      setPage(readDemo(workspaceId));
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    getFacebookPage(workspaceId)
      .then((value) => { if (active) setPage(value); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível verificar a conexão.'); })
      .finally(() => { if (active) setLoading(false); });
    isFacebookConfigured()
      .then((value) => { if (active) setConfigured(value); })
      .catch(() => { if (active) setConfigured(null); });
    return () => { active = false; };
  }, [workspaceId, demoMode, version]);

  useEffect(() => {
    // Volta do login com mais de uma Página: busca as opções (sem tokens) para a pessoa escolher.
    if (!choiceId || !workspaceId || demoMode) return undefined;
    let active = true;
    getFacebookChoices(workspaceId, choiceId)
      .then((options) => { if (active) setChoices(options); })
      .catch((reason) => {
        if (!active) return;
        setChoiceId('');
        setNotice({ ok: false, message: reason instanceof Error ? reason.message : 'Não foi possível carregar as Páginas.' });
      });
    return () => { active = false; };
  }, [choiceId, workspaceId, demoMode]);

  const connect = useCallback(async (demoName?: string) => {
    setError('');
    if (demoMode) {
      const name = (demoName || '').trim();
      if (!name) return;
      const next = demoPage(workspaceId, name);
      writeDemo(workspaceId, next);
      setPage(next);
      return;
    }
    setBusy(true);
    try {
      await startFacebookConnect(workspaceId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível iniciar a conexão.');
      setBusy(false);
    }
  }, [demoMode, workspaceId]);

  const choose = useCallback(async (pageId: string) => {
    setBusy(true);
    setError('');
    try {
      await selectFacebookPage(workspaceId, choiceId, pageId);
      setChoices(null);
      setChoiceId('');
      setNotice({ ok: true, message: 'Página do Facebook ligada a esta empresa. Ela já vale para todas as ferramentas dela.' });
      setVersion((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível ligar a Página.');
    } finally {
      setBusy(false);
    }
  }, [choiceId, workspaceId]);

  const cancelChoice = useCallback(() => { setChoices(null); setChoiceId(''); }, []);

  const disconnect = useCallback(async () => {
    setError('');
    if (demoMode) {
      writeDemo(workspaceId, null);
      setPage(null);
      return;
    }
    setBusy(true);
    try {
      await disconnectFacebook(workspaceId);
      setPage(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível desconectar.');
    } finally {
      setBusy(false);
    }
  }, [demoMode, workspaceId]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const clearNotice = useCallback(() => setNotice(null), []);

  return { workspaceId, demo: demoMode, page, loading, error, configured, busy, choices, connect, choose, cancelChoice, disconnect, reload, notice, clearNotice };
}
