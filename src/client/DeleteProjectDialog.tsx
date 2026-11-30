import { useEffect, useRef } from 'react';

export function DeleteProjectDialog({ name, busy, error, onCancel, onConfirm }: {
  name: string;
  busy: boolean;
  error: string;
  onCancel(): void;
  onConfirm(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="project-dialog delete-project-dialog" aria-labelledby="delete-project-title"
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}
    onKeyDown={event => event.stopPropagation()}>
    <form onSubmit={event => { event.preventDefault(); if (!busy) onConfirm(); }}>
      <h2 id="delete-project-title">Delete “{name}”?</h2>
      <p>This permanently deletes the project, including its audio, scenes, settings, and backups. Unsaved changes will also be lost. This cannot be undone.</p>
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" autoFocus disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="danger" type="submit" disabled={busy}>{busy ? 'Deleting…' : 'Delete project'}</button>
      </div>
    </form>
  </dialog>;
}
