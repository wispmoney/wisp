import {type ReactNode, useId} from 'react';
import {createPortal} from 'react-dom';

import {CommitButton} from '@/components/shared/commit-button';

export function EditStep({
  footer,
  save,
  busy,
  failed,
  disabled,
  onSave,
  children,
}: {
  footer: HTMLElement | null;
  save: string;
  busy: boolean;
  failed: boolean;
  disabled: boolean;
  onSave: () => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <form
      id={id}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      {children}
      {footer &&
        createPortal(
          <CommitButton busy={busy} disabled={disabled} failure={null} onClick={onSave}>
            {failed ? 'Try again' : save}
          </CommitButton>,
          footer,
        )}
    </form>
  );
}
