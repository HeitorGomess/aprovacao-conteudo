import { useState, type FormEvent } from 'react';
import BrandLockup from './BrandLockup';
import DeleteArchivedWorkspaceDialog from './DeleteArchivedWorkspaceDialog';
import DropdownSelect from './DropdownSelect';
import type { WorkspaceSummary } from '../features/content-approval/contentService';
import { getWorkspaceDisplayName } from '../features/content-approval/workspaceLabels';

function getErrorMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'object' && reason !== null && 'message' in reason && typeof reason.message === 'string') {
    return reason.message;
  }
  return 'Ocorreu um erro inesperado.';
}

function getWorkspaceInitials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase('pt-BR');
}

interface WorkspaceSwitcherProps {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string;
  canManage: boolean;
  onChange: (workspaceId: string) => void;
  onManageTeam?: () => void;
  /** The two tools of the header: the planning calendar and Agendar posts. The active one is green. */
  onOpenPlanning?: () => void;
  onOpenScheduler?: () => void;
  activeTool?: 'planning' | 'scheduler' | null;
}

export default function WorkspaceSwitcher({
  workspaces,
  activeWorkspaceId,
  canManage,
  onChange,
  onManageTeam,
  onOpenPlanning,
  onOpenScheduler,
  activeTool = null,
}: WorkspaceSwitcherProps) {
  return (
    <div className="workspace-controls">
      <DropdownSelect
        ariaLabel="Trocar empresa"
        className="workspace-header-dropdown"
        value={activeWorkspaceId}
        onChange={onChange}
        options={workspaces.filter((workspace) => !workspace.archivedAt).map((workspace) => {
          const displayName = getWorkspaceDisplayName(workspace);
          return {
            value: workspace.id,
            label: displayName,
            avatarUrl: workspace.avatarUrl,
            avatarFallback: getWorkspaceInitials(displayName),
          };
        })}
      />
      {canManage && onManageTeam && (
        <button className="button" onClick={onManageTeam} type="button">Gerenciar empresa</button>
      )}
      {onOpenPlanning && (
        <button aria-pressed={activeTool === 'planning'} className="button tool-button" onClick={onOpenPlanning} type="button">
          Planejamento
        </button>
      )}
      {onOpenScheduler && (
        <button aria-pressed={activeTool === 'scheduler'} className="button tool-button tool-button-beta" onClick={onOpenScheduler} type="button">
          <span className="beta-tag" aria-label="(beta)">beta</span>
          Agendar posts
        </button>
      )}
    </div>
  );
}

interface WorkspaceSetupPageProps {
  error: string;
  pending: boolean;
  archivedWorkspaces: WorkspaceSummary[];
  onCreate: (name: string) => Promise<void>;
  onRestoreWorkspace: (workspaceId: string) => Promise<void>;
  onDeleteWorkspace: (workspaceId: string) => Promise<void>;
  onLogout: () => void;
}

export function WorkspaceSetupPage({
  error,
  pending,
  archivedWorkspaces,
  onCreate,
  onRestoreWorkspace,
  onDeleteWorkspace,
  onLogout,
}: WorkspaceSetupPageProps) {
  const [name, setName] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const [restoringWorkspaceId, setRestoringWorkspaceId] = useState('');
  const [workspaceToDelete, setWorkspaceToDelete] = useState<WorkspaceSummary | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleteNotice, setDeleteNotice] = useState('');
  const [deletingWorkspaceId, setDeletingWorkspaceId] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onCreate(name.trim());
  }

  async function restore(workspace: WorkspaceSummary) {
    setRestoringWorkspaceId(workspace.id);
    setRestoreError('');
    try {
      await onRestoreWorkspace(workspace.id);
    } catch (reason) {
      setRestoreError(getErrorMessage(reason));
    } finally {
      setRestoringWorkspaceId('');
    }
  }

  async function deleteArchivedWorkspace() {
    if (!workspaceToDelete) return;
    setDeletingWorkspaceId(workspaceToDelete.id);
    setDeleteError('');
    setDeleteNotice('');
    try {
      await onDeleteWorkspace(workspaceToDelete.id);
      setDeleteNotice(`${workspaceToDelete.name} foi excluída permanentemente.`);
      setWorkspaceToDelete(null);
    } catch (reason) {
      setDeleteError(getErrorMessage(reason));
    } finally {
      setDeletingWorkspaceId('');
    }
  }

  return (
    <main className="workspace-onboarding">
      <header className="marketing-nav">
        <BrandLockup />
        <button className="button" onClick={onLogout} type="button">Sair</button>
      </header>
      <section className="workspace-setup-card">
        <p className="eyebrow">SEU ESPAÇO DE TRABALHO</p>
        <h1>Crie o painel da sua empresa</h1>
        <p className="muted">Cada empresa tem conteúdo e equipe separados. Você será o administrador e poderá adicionar usuários cadastrados.</p>
        <form className="login-form" onSubmit={(event) => void submit(event)}>
          <label>
            Nome da empresa
            <input
              autoFocus
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary auth-submit" disabled={pending || name.trim().length < 2} type="submit">
            {pending ? 'Criando painel…' : 'Criar painel'}
          </button>
        </form>
        {archivedWorkspaces.length > 0 && (
          <section className="workspace-archived-list workspace-onboarding-archived">
            <h2>Empresas arquivadas</h2>
            <p className="muted">Os dados dessas empresas continuam preservados.</p>
            {archivedWorkspaces.map((workspace) => (
              <div className="workspace-archived-row" key={workspace.id}>
                <strong>{workspace.name}</strong>
                <div className="workspace-archived-actions">
                  <button
                    className="button"
                    disabled={restoringWorkspaceId !== '' || deletingWorkspaceId !== ''}
                    onClick={() => void restore(workspace)}
                    type="button"
                  >
                    {restoringWorkspaceId === workspace.id ? 'Restaurando…' : 'Restaurar'}
                  </button>
                  <button
                    className="button button-danger"
                    disabled={restoringWorkspaceId !== '' || deletingWorkspaceId !== ''}
                    onClick={() => {
                      setDeleteError('');
                      setWorkspaceToDelete(workspace);
                    }}
                    type="button"
                  >
                    Excluir
                  </button>
                </div>
              </div>
            ))}
            {restoreError && <p className="form-error" role="alert">{restoreError}</p>}
            {deleteNotice && <p className="notice workspace-success" role="status">{deleteNotice}</p>}
          </section>
        )}
      </section>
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
    </main>
  );
}
