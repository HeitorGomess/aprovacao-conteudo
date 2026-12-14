import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';

interface CreateWorkspaceDialogProps {
  onCreate: (name: string) => Promise<void>;
  onClose: () => void;
}

/** "Nova empresa": opened from the profile menu, right above "Gerenciar empresa". */
export default function CreateWorkspaceDialog({ onCreate, onClose }: CreateWorkspaceDialogProps) {
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      await onCreate(name.trim());
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : typeof reason === 'object' && reason && 'message' in reason ? String(reason.message) : 'Ocorreu um erro inesperado.');
    } finally {
      setPending(false);
    }
  }

  return createPortal(
    <div className="modal-backdrop workspace-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !pending) onClose();
    }}>
      <section className="workspace-modal" role="dialog" aria-modal="true" aria-labelledby="workspace-create-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">NOVO ESPAÇO DE TRABALHO</p>
            <h2 id="workspace-create-title">Criar empresa</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Fechar" disabled={pending} onClick={onClose}>×</button>
        </header>
        <form className="workspace-create-form" onSubmit={(event) => void submit(event)}>
          <p className="muted">A empresa terá conteúdos e equipe separados. Você será o administrador e poderá adicionar usuários cadastrados.</p>
          <label>
            Nome da empresa
            <input
              autoFocus
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Minha Empresa"
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <footer className="modal-footer">
            <button className="button" disabled={pending} onClick={onClose} type="button">Cancelar</button>
            <button className="button button-primary" disabled={pending || name.trim().length < 2} type="submit">
              {pending ? 'Criando…' : 'Criar empresa'}
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body,
  );
}
