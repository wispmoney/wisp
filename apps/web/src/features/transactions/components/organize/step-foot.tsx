import type {ReactNode} from 'react';
import {createPortal} from 'react-dom';

import {FailingLine, type FailureInPlace} from '@/components/core/gives-way';
import {CommitButton} from '@/components/shared/commit-button';

import {useOrganizeForm} from './organize-form';

export function StepFoot({
  line = null,
  failure,
  busy,
  busyLabel,
  disabled = false,
  locked,
  negative = false,
  onCommit,
  children,
}: {
  line?: ReactNode;
  failure: FailureInPlace;
  busy: boolean;
  busyLabel?: string;
  disabled?: boolean;
  locked?: boolean;
  negative?: boolean;
  onCommit: () => void;
  children: string;
}) {
  const {foot} = useOrganizeForm();
  return (
    foot &&
    createPortal(
      <div className='grid grid-cols-1 gap-2'>
        <div className='font-text text-detail text-balance wrap-anywhere text-ink-soft'>
          <FailingLine failure={failure}>{line}</FailingLine>
        </div>
        <CommitButton
          negative={negative}
          busy={busy}
          busyLabel={busyLabel}
          disabled={disabled && !busy}
          locked={locked}
          failure={null}
          onClick={onCommit}
        >
          {failure.text === undefined ? children : 'Try again'}
        </CommitButton>
      </div>,
      foot,
    )
  );
}
