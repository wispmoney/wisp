import {createPortal} from 'react-dom';

import {FailureAboveButton, type FailureInPlace} from '@/components/core/gives-way';
import {CommitButton} from '@/components/shared/commit-button';

import {useOrganizeForm} from './organize-form';

export function StepFoot({
  failure,
  busy,
  busyLabel,
  disabled = false,
  locked,
  negative = false,
  onCommit,
  children,
}: {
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
        <FailureAboveButton size='detail' failure={failure} />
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
