import {createPortal} from 'react-dom';

import type {FailureInPlace} from '@/components/core/gives-way';
import {CommitUnderFailure} from '@/components/shared/commit-button';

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
      <CommitUnderFailure
        negative={negative}
        busy={busy}
        busyLabel={busyLabel}
        disabled={disabled && !busy}
        locked={locked}
        failure={failure}
        onClick={onCommit}
      >
        {children}
      </CommitUnderFailure>,
      foot,
    )
  );
}
