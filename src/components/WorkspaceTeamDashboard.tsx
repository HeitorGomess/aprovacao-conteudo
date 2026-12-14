import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import AccountAvatar from './AccountAvatar';
import WorkspaceAvatar from './WorkspaceAvatar';
import ProfileMenu from './ProfileMenu';
import BrandLockup from './BrandLockup';
import ThemeToggle from './ThemeToggle';
import DeleteArchivedWorkspaceDialog from './DeleteArchivedWorkspaceDialog';
import WorkspaceSwitcher from './WorkspaceSwitcher';
import WorkspaceConnections from './WorkspaceConnections';
import type { WorkspaceInstagram } from '../features/connections/useWorkspaceInstagram';
import type { WorkspaceFacebook } from '../features/connections/useWorkspaceFacebook';
import {
  addWorkspaceMember,
  listWorkspaceMembers,
  setWorkspaceMemberRole,
  type WorkspaceMember,
  type WorkspaceRole,
  type WorkspaceAvatarUpdate,
  type WorkspaceSummary,
} from '../features/content-approval/contentService';
import { getWorkspaceDisplayName } from '../features/content-approval/workspaceLabels';

interface WorkspaceTeamDashboardProps {
  demoMode: boolean;
  workspaceId: string;
  workspaceSlug: string;
  workspaceName: string;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string;
  canManage: boolean;
  isSystemAdmin: boolean;
  profileName: string;
  avatarUrl: string;
  onChangeWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (name: string) => Promise<void>;
  onRenameWorkspace: (workspaceId: string, name: string) => Promise<void>;
  onSaveWorkspaceAvatar: (workspaceId: string, avatarFile: File | null) => Promise<WorkspaceAvatarUpdate>;
  onArchiveWorkspace: (workspaceId: string) => Promise<void>;
  onRestoreWorkspace: (workspaceId: string) => Promise<void>;
  onDeleteWorkspace: (workspaceId: string) => Promise<void>;
  onManageCompany: () => void;
  onOpenPanel: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
  onExitDemo: () => void;
  /** Gerenciar empresa tem duas partes: equipe e configuração, e as conexões (redes sociais e CRMs) da empresa. */
  section?: 'team' | 'connections';
  onOpenSection?: (section: 'team' | 'connections') => void;
  instagram?: WorkspaceInstagram;
  facebook?: WorkspaceFacebook;
  onOpenScheduler?: () => void;
  onOpenPlanning?: () => void;
}

const demoMembers: WorkspaceMember[] = [
  { userId: 'demo-owner', email: 'admin@exemplo.com', role: 'administrador', isOwner: true },
  { userId: 'demo-programmer', email: 'programador@exemplo.com', role: 'programador', isOwner: false },
  { userId: 'demo-reviewer', email: 'revisor@exemplo.com', role: 'revisor', isOwner: false },
];

function getDemoMembers(workspaceId: string): WorkspaceMember[] {
  if (workspaceId === 'demo-workspace') return demoMembers;
  return [{
    userId: `${workspaceId}-owner`,
    email: 'admin@exemplo.com',
    role: 'administrador',
    isOwner: true,
  }];
}

const roleLabels: Record<WorkspaceRole, string> = {
  administrador: 'Administrador',
  programador: 'Programador',
  revisor: 'Revisor',
};

function getErrorMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'object' && reason !== null && 'message' in reason && typeof reason.message === 'string') {
    const message = reason.message;
    if (message.includes('Could not find the function') || message.includes('list_workspace_members')) {
      return 'A gestão de equipes não está configurada neste Supabase. Execute o arquivo completo SUPABASE_SETUP.sql no SQL Editor.';
    }
    return message;
  }
  return 'Ocorreu um erro inesperado.';
}

export default function WorkspaceTeamDashboard({
  demoMode,
  workspaceId,
  workspaceSlug,
  workspaceName,
  workspaces,
  activeWorkspaceId,
  canManage,
  isSystemAdmin,
  profileName,
  avatarUrl,
  onChangeWorkspace,
  onCreateWorkspace,
  onRenameWorkspace,
  onSaveWorkspaceAvatar,
  onArchiveWorkspace,
  onRestoreWorkspace,
  onDeleteWorkspace,
  onManageCompany,
  onOpenPanel,
  onOpenSettings,
  onSignOut,
  onExitDemo,
  section = 'team',
  onOpenSection,
  instagram,
  facebook,
  onOpenScheduler,
  onOpenPlanning,
}: WorkspaceTeamDashboardProps) {
  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  const workspaceIsPersonal = Boolean(activeWorkspace?.isPersonal);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingUserId, setSavingUserId] = useState('');
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('revisor');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [workspaceNameInput, setWorkspaceNameInput] = useState(workspaceName);
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [workspaceAvatarFile, setWorkspaceAvatarFile] = useState<File | null>(null);
  const [workspaceAvatarPreview, setWorkspaceAvatarPreview] = useState('');
  const [removeWorkspaceAvatar, setRemoveWorkspaceAvatar] = useState(false);
  const [savingWorkspaceAvatar, setSavingWorkspaceAvatar] = useState(false);
  const [workspaceToDelete, setWorkspaceToDelete] = useState<WorkspaceSummary | null>(null);
  const [deletingWorkspaceId, setDeletingWorkspaceId] = useState('');
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    setWorkspaceNameInput(workspaceName);
  }, [workspaceName]);

  useEffect(() => {
    if (!workspaceAvatarPreview) return;
    return () => URL.revokeObjectURL(workspaceAvatarPreview);
  }, [workspaceAvatarPreview]);

  useEffect(() => {
    setWorkspaceAvatarFile(null);
    setWorkspaceAvatarPreview('');
    setRemoveWorkspaceAvatar(false);
  }, [workspaceId]);

  const refreshMembers = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    setRefreshing(true);
    setError('');
    try {
      setMembers(demoMode ? getDemoMembers(workspaceId) : await listWorkspaceMembers(workspaceId));
    } catch (reason) {
      setError(`Não foi possível carregar a equipe: ${getErrorMessage(reason)}`);
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [demoMode, workspaceId]);

  useEffect(() => {
    void refreshMembers(true);
    if (demoMode) return;

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshMembers();
    };
    const intervalId = window.setInterval(refreshWhenVisible, 30_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [demoMode, refreshMembers]);

  const visibleMembers = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase('pt-BR');
    return normalized
      ? members.filter((member) => member.email.toLocaleLowerCase('pt-BR').includes(normalized))
      : members;
  }, [members, search]);

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAdding(true);
    setError('');
    setNotice('');
    try {
      if (!demoMode) await addWorkspaceMember(workspaceId, email, role);
      else if (!members.some((member) => member.email.toLowerCase() === email.trim().toLowerCase())) {
        setMembers((current) => [...current, {
          userId: `demo-${Date.now()}`,
          email: email.trim(),
          role,
          isOwner: false,
        }]);
      } else {
        throw new Error('Esta conta já está na equipe.');
      }
      if (!demoMode) await refreshMembers();
      setEmail('');
      setNotice('A pessoa foi adicionada à equipe desta empresa.');
    } catch (reason) {
      setError(`Não foi possível adicionar a pessoa: ${getErrorMessage(reason)}`);
    } finally {
      setAdding(false);
    }
  }

  async function changeRole(member: WorkspaceMember, nextRole: WorkspaceRole | 'sem_acesso') {
    setSavingUserId(member.userId);
    setError('');
    setNotice('');
    try {
      if (!demoMode) await setWorkspaceMemberRole(workspaceId, member.userId, nextRole);
      setMembers((current) => nextRole === 'sem_acesso'
        ? current.filter((item) => item.userId !== member.userId)
        : current.map((item) => item.userId === member.userId ? { ...item, role: nextRole } : item));
      setNotice(nextRole === 'sem_acesso'
        ? 'A pessoa foi removida desta empresa; o acesso às outras empresas não foi alterado.'
        : 'Perfil atualizado somente nesta empresa.');
    } catch (reason) {
      setError(`Não foi possível atualizar o perfil: ${getErrorMessage(reason)}`);
    } finally {
      setSavingUserId('');
    }
  }

  async function renameCurrentWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingWorkspace(true);
    setError('');
    setNotice('');
    try {
      await onRenameWorkspace(workspaceId, workspaceNameInput.trim());
      setNotice('Nome da empresa atualizado.');
    } catch (reason) {
      setError(`Não foi possível renomear a empresa: ${getErrorMessage(reason)}`);
    } finally {
      setSavingWorkspace(false);
    }
  }

  function chooseWorkspaceAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    setError('');
    setNotice('');
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      setError('Escolha uma imagem JPG, PNG, GIF ou WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('A imagem deve ter no máximo 5 MB.');
      return;
    }
    setWorkspaceAvatarFile(file);
    setWorkspaceAvatarPreview(URL.createObjectURL(file));
    setRemoveWorkspaceAvatar(false);
  }

  async function saveCurrentWorkspaceAvatar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingWorkspaceAvatar(true);
    setError('');
    setNotice('');
    try {
      const result = await onSaveWorkspaceAvatar(workspaceId, removeWorkspaceAvatar ? null : workspaceAvatarFile);
      setWorkspaceAvatarFile(null);
      setWorkspaceAvatarPreview('');
      setRemoveWorkspaceAvatar(false);
      setNotice(result.warning || 'A foto da empresa foi atualizada.');
    } catch (reason) {
      setError(`Não foi possível atualizar a foto da empresa: ${getErrorMessage(reason)}`);
    } finally {
      setSavingWorkspaceAvatar(false);
    }
  }

  async function archiveCurrentWorkspace() {
    setSavingWorkspace(true);
    setError('');
    setNotice('');
    try {
      await onArchiveWorkspace(workspaceId);
      setNotice('Empresa arquivada. Seus conteúdos e equipe foram preservados.');
    } catch (reason) {
      setError(`Não foi possível arquivar a empresa: ${getErrorMessage(reason)}`);
    } finally {
      setSavingWorkspace(false);
    }
  }

  async function restoreArchivedWorkspace(archivedWorkspace: WorkspaceSummary) {
    setSavingWorkspace(true);
    setError('');
    setNotice('');
    try {
      await onRestoreWorkspace(archivedWorkspace.id);
      setNotice(`${archivedWorkspace.name} foi restaurada.`);
    } catch (reason) {
      setError(`Não foi possível restaurar a empresa: ${getErrorMessage(reason)}`);
    } finally {
      setSavingWorkspace(false);
    }
  }

  async function deleteArchivedWorkspace() {
    if (!workspaceToDelete) return;
    setDeletingWorkspaceId(workspaceToDelete.id);
    setDeleteError('');
    try {
      await onDeleteWorkspace(workspaceToDelete.id);
      setNotice(`${workspaceToDelete.name} foi excluída permanentemente.`);
      setWorkspaceToDelete(null);
    } catch (reason) {
      setDeleteError(`Não foi possível excluir a empresa: ${getErrorMessage(reason)}`);
    } finally {
      setDeletingWorkspaceId('');
    }
  }

  return (
    <main className="page-shell">
      <header className="topbar workspace-admin-topbar">
        <div className="workspace-admin-brand">
          <BrandLockup onHome={onOpenPanel} />
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            canManage={false}
            onChange={onChangeWorkspace}
            onOpenPlanning={onOpenPlanning}
            onOpenScheduler={onOpenScheduler}
          />
        </div>
        <div className="user-menu">
          <ThemeToggle />
          <ProfileMenu
            displayName={profileName || 'Meu perfil'}
            avatarUrl={avatarUrl}
            onOpenSettings={onOpenSettings}
            onManageCompany={onManageCompany}
            onCreateWorkspace={onCreateWorkspace}
            onSignOut={onSignOut}
          />
        </div>
      </header>

      {demoMode && (
        <div className="notice demo-banner" role="status">
          <span>Modo demonstração: alterações fictícias não são salvas.</span>
          <button className="button demo-exit-button" onClick={onExitDemo} type="button">Abrir gestão real</button>
        </div>
      )}

      <section className="admin-intro admin-intro-row">
        <div>
          <button className="button" onClick={onOpenPanel} type="button">Voltar ao painel</button>
          <p className="eyebrow">{workspaceIsPersonal ? 'ESPAÇO PESSOAL' : 'EMPRESA'}</p>
          <h2>{section === 'connections' ? `Conexões de ${workspaceName}` : `Gerenciar ${workspaceName}`}</h2>
          {section === 'team' && <p>
            {workspaceIsPersonal
              ? 'Este é seu espaço de trabalho pessoal. Você administra seu conteúdo e pode convidar pessoas se quiser.'
              : 'Os perfis aqui valem apenas para esta empresa. A mesma pessoa pode ter outro perfil em outro painel.'}
          </p>}
        </div>
        {section === 'team' && !demoMode && (
          <button className="button" disabled={refreshing || adding || savingUserId !== ''} onClick={() => void refreshMembers()} type="button">
            {refreshing ? 'Atualizando…' : 'Atualizar equipe'}
          </button>
        )}
      </section>

      {onOpenSection && (
        <nav className="qr-tabs company-tabs" aria-label="Gerenciar empresa">
          <button aria-current={section === 'team' ? 'page' : undefined} onClick={() => onOpenSection('team')} type="button">Equipe e configuração</button>
          <button aria-current={section === 'connections' ? 'page' : undefined} onClick={() => onOpenSection('connections')} type="button">Conexões</button>
        </nav>
      )}

      {section === 'connections' && instagram ? (
        <WorkspaceConnections workspaceName={workspaceName} instagram={instagram} facebook={facebook} canManage={canManage} embedded onOpenScheduler={onOpenScheduler} />
      ) : (
        <>

      <section className="permission-legend" aria-label="Perfis do espaço">
        <article><strong>Administrador</strong><span>Gerencia a equipe e todos os conteúdos deste espaço.</span></article>
        <article><strong>Programador</strong><span>Cria, importa, edita e exclui conteúdos deste espaço.</span></article>
        <article><strong>Revisor</strong><span>Visualiza conteúdos em revisão, ajustes e aprovados e registra pareceres.</span></article>
      </section>

      {canManage && (
        <section className="workspace-settings-section">
          <div className="workspace-settings-heading">
            <div>
              <p className="eyebrow">CONFIGURAÇÃO</p>
              <h3>{workspaceIsPersonal ? 'Configuração do espaço pessoal' : 'Configuração da empresa'}</h3>
              <p>
                {workspaceIsPersonal
                  ? 'Altere o nome do seu espaço pessoal.'
                  : 'Altere o nome ou arquive este espaço sem apagar o conteúdo e a equipe.'}
              </p>
            </div>
          </div>
          <form className="workspace-rename-form" onSubmit={(event) => void renameCurrentWorkspace(event)}>
            <label>
              {workspaceIsPersonal ? 'Nome do espaço' : 'Nome da empresa'}
              <input
                maxLength={80}
                minLength={2}
                required
                value={workspaceNameInput}
                onChange={(event) => setWorkspaceNameInput(event.target.value)}
              />
            </label>
            <button
              className="button button-primary"
              disabled={savingWorkspace || workspaceNameInput.trim().length < 2 || workspaceNameInput.trim() === workspaceName}
              type="submit"
            >
              {savingWorkspace ? 'Salvando…' : 'Salvar nome'}
            </button>
            {workspaceSlug !== 'your-space' && !workspaceIsPersonal && (
              <button
                className="button button-danger"
                disabled={savingWorkspace}
                onClick={() => void archiveCurrentWorkspace()}
                type="button"
              >
                Arquivar empresa
              </button>
            )}
          </form>

          <form className="workspace-avatar-form" onSubmit={(event) => void saveCurrentWorkspaceAvatar(event)}>
            <WorkspaceAvatar
              url={workspaceAvatarPreview || activeWorkspace?.avatarUrl}
              fallback={workspaceName.trim().slice(0, 2).toLocaleUpperCase('pt-BR') || 'ES'}
              size="large"
            />
            <label>
              {workspaceIsPersonal ? 'Foto do espaço' : 'Foto da empresa'}
              <input
                accept="image/jpeg,image/png,image/gif,image/webp"
                disabled={savingWorkspaceAvatar}
                onChange={chooseWorkspaceAvatar}
                type="file"
              />
              <span className="muted">JPG, PNG, GIF ou WebP, até 5 MB.</span>
            </label>
            <div className="workspace-avatar-actions">
              <button
                className="button button-primary"
                disabled={savingWorkspaceAvatar || (!workspaceAvatarFile && !removeWorkspaceAvatar)}
                type="submit"
              >
                {savingWorkspaceAvatar ? 'Salvando…' : 'Salvar foto'}
              </button>
              <button
                className="button"
                disabled={savingWorkspaceAvatar || (!workspaceAvatarFile && !activeWorkspace?.avatarUrl)}
                onClick={() => {
                  setWorkspaceAvatarFile(null);
                  setWorkspaceAvatarPreview('');
                  setRemoveWorkspaceAvatar(Boolean(activeWorkspace?.avatarUrl));
                }}
                type="button"
              >
                Remover foto
              </button>
            </div>
          </form>

          {workspaces.some((workspace) => workspace.archivedAt) && (
            <div className="workspace-archived-list">
              <h4>Empresas arquivadas</h4>
              {workspaces.filter((workspace) => workspace.archivedAt).map((workspace) => {
                const canRestore = isSystemAdmin || workspace.isOwner || workspace.role === 'administrador';
                return (
                  <div className="workspace-archived-row" key={workspace.id}>
                    <div>
                      <strong>{getWorkspaceDisplayName(workspace)}</strong>
                      <span>Conteúdos e equipe preservados</span>
                    </div>
                    {canRestore && (
                      <div className="workspace-archived-actions">
                        <button
                          className="button"
                          disabled={savingWorkspace || deletingWorkspaceId !== ''}
                          onClick={() => void restoreArchivedWorkspace(workspace)}
                          type="button"
                        >
                          Restaurar
                        </button>
                        <button
                          className="button button-danger"
                          disabled={savingWorkspace || deletingWorkspaceId !== ''}
                          onClick={() => {
                            setDeleteError('');
                            setWorkspaceToDelete(workspace);
                          }}
                          type="button"
                        >
                          Excluir
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <form className="workspace-member-form" onSubmit={(event) => void addMember(event)}>
        <label>
          E-mail da conta
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="pessoa@empresa.com"
          />
        </label>
        <label>
          Perfil nesta empresa
          <select value={role} onChange={(event) => setRole(event.target.value as WorkspaceRole)}>
            <option value="revisor">Revisor</option>
            <option value="programador">Programador</option>
            <option value="administrador">Administrador</option>
          </select>
        </label>
        <button className="button button-primary" disabled={adding || email.trim() === ''} type="submit">
          {adding ? 'Adicionando…' : 'Adicionar à empresa'}
        </button>
        <p className="muted">A pessoa precisa criar a conta e confirmar o e-mail antes de ser adicionada.</p>
      </form>

      {error && <div className="notice" role="alert">{error}</div>}
      {notice && <div className="notice workspace-success" role="status">{notice}</div>}

      {loading ? (
        <div className="empty-state"><p>Carregando equipe…</p></div>
      ) : (
        <>
          <div className="account-tools">
            <label>
              <span className="sr-only">Buscar pessoa por e-mail</span>
              <input
                type="search"
                placeholder="Buscar pessoa por e-mail"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <span className="muted">{visibleMembers.length} de {members.length} pessoas</span>
          </div>
          <section className="account-list" aria-label={`Equipe de ${workspaceName}`}>
            <div className="account-list-heading">
              <span>Pessoa ({visibleMembers.length})</span>
              <span>Perfil nesta empresa</span>
            </div>
            {visibleMembers.map((member) => (
              <div className="account-row" key={member.userId}>
                <div className="account-identity">
                  <AccountAvatar email={member.email} avatarUrl={member.avatarUrl} />
                  <span>{member.email}{member.isOwner ? ' · Proprietário' : ''}</span>
                </div>
                <div className="account-role">
                  {member.isOwner ? (
                    <span className="role-badge">{roleLabels.administrador}</span>
                  ) : (
                    <select
                      aria-label={`Perfil de ${member.email} nesta empresa`}
                      disabled={savingUserId !== ''}
                      value={member.role}
                      onChange={(event) => void changeRole(member, event.target.value as WorkspaceRole | 'sem_acesso')}
                    >
                      <option value="administrador">Administrador</option>
                      <option value="programador">Programador</option>
                      <option value="revisor">Revisor</option>
                      <option value="sem_acesso">Remover desta empresa</option>
                    </select>
                  )}
                  {savingUserId === member.userId && <span className="muted">Salvando…</span>}
                </div>
              </div>
            ))}
            {visibleMembers.length === 0 && (
              <div className="empty-state"><p>Nenhuma pessoa corresponde à busca.</p></div>
            )}
          </section>
        </>
      )}
      {workspaceToDelete && (
        <DeleteArchivedWorkspaceDialog
          workspaceName={workspaceToDelete.name}
          pending={deletingWorkspaceId === workspaceToDelete.id}
          error={deleteError}
          onClose={() => {
            setWorkspaceToDelete(null);
            setDeleteError('');
          }}
          onConfirm={() => void deleteArchivedWorkspace()}
        />
      )}
        </>
      )}
    </main>
  );
}
