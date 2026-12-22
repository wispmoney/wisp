import type {BankTransactionBulkCategoryPreview} from '@wisp/contracts';
import {type RefObject, useEffect, useRef} from 'react';

import {Layer} from '@/components/core/layer';
import {useBulkCategoryPreview} from '@/features/banking/api/use-bulk-category-preview';

import type {BulkSave} from '../../hooks/use-bulk-edit';
import type {BulkEdit} from '../../utils/bulk-edits';
import {correctionFailure} from '../../utils/details';
import {countLabel} from '../../utils/lines';
import {CategoryStep} from '../details/category-step';
import {CommitButton} from '../details/commit-button';
import type {BulkDraft, BulkStep} from './bulk-draft';
import {BulkReviewStep} from './review-step';
import {BulkTagStep} from './tag-step';
import {BulkTotalsStep} from './totals-step';

const TITLES: Record<BulkStep, string> = {
  category: 'Change category',
  review: 'Review changes',
  tags: 'Add a tag',
  totals: 'In totals',
};

function reviewed(
  {selected, includesSimilar}: BulkDraft,
  preview: BankTransactionBulkCategoryPreview | undefined,
) {
  const picked = preview?.selected ?? selected;
  return includesSimilar && preview ? picked + preview.transactions.length : picked;
}

function pending(
  draft: BulkDraft,
  preview: BankTransactionBulkCategoryPreview | undefined,
): {label: string; edit: BulkEdit} | null {
  const {selection, selected, step, category, includesSimilar, tag, leaveOut} = draft;
  const count = countLabel(selected);
  switch (step) {
    case 'category':
      return null;
    case 'review':
      return {
        label: `Update ${countLabel(reviewed(draft, preview))}`,
        edit: {
          kind: 'category',
          selection,
          selected: preview?.selected ?? selected,
          category: category!,
          scope: includesSimilar ? 'ALL' : 'SELECTED',
        },
      };
    case 'tags':
      return tag && {label: `Tag ${count}`, edit: {kind: 'tags', selection, selected, tag}};
    case 'totals':
      return {
        label: leaveOut ? `Leave out ${count}` : `Count ${count} again`,
        edit: {kind: 'totals', selection, selected, leftOutOfTotals: leaveOut},
      };
  }
}

export function BulkSheet({
  draft,
  open,
  opener,
  save,
  saveState,
  onChange,
  onSave,
  onClose,
}: {
  draft: BulkDraft;
  open: boolean;
  opener: HTMLElement;
  save: BulkSave;
  saveState: RefObject<HTMLButtonElement | null>;
  onChange: (change: (now: BulkDraft) => Partial<BulkDraft>) => void;
  onSave: (edit: BulkEdit) => void;
  onClose: () => void;
}) {
  const {phase} = save;
  const isLocked = save.sent !== null;
  const {step, category, selection, selected} = draft;
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = open;
    return () => {
      isShown.current = false;
    };
  }, [open]);
  const preview = useBulkCategoryPreview(
    step === 'review' && category ? {...selection, category} : null,
    selected,
  );
  const change = (next: Partial<BulkDraft>) => {
    save.forgetFailure();
    onChange(() => next);
  };
  const next = pending(draft, preview.data);
  const isRetry = phase === 'failed' || phase === 'unreachable';
  const busy = phase === 'saving' || phase === 'checking';

  const body = () => {
    switch (step) {
      case 'category':
        return (
          <CategoryStep
            current={null}
            onChoose={(chosen) =>
              change({category: chosen, includesSimilar: false, step: 'review'})
            }
          />
        );
      case 'review':
        return (
          <BulkReviewStep
            draft={{...draft, category: category!}}
            preview={preview}
            onIncludeSimilar={(includesSimilar) => change({includesSimilar})}
          />
        );
      case 'tags':
        return (
          <BulkTagStep
            draft={draft}
            isShown={() => isShown.current}
            onChange={(next) => {
              save.forgetFailure();
              onChange(next);
            }}
          />
        );
      case 'totals':
        return <BulkTotalsStep draft={draft} onChange={(leaveOut) => change({leaveOut})} />;
    }
  };

  return (
    <Layer
      open={open}
      above
      title={TITLES[step]}
      opener={opener}
      returnTo={() => (isLocked ? saveState.current : opener)}
      onClose={onClose}
      onBack={step === 'review' && !isLocked ? () => change({step: 'category'}) : undefined}
      footer={
        step !== 'category' && (
          <CommitButton
            action={phase === 'unreachable' ? 'check' : 'save'}
            busy={busy}
            busyLabel={phase === 'checking' ? 'Checking…' : 'Saving…'}
            isRetry={isRetry}
            disabled={
              !next ||
              (selected === 0 && !isLocked) ||
              (step === 'review' && preview.isPending && !isLocked)
            }
            failure={correctionFailure(phase)}
            onClick={() => (phase === 'unreachable' ? save.check() : onSave(next!.edit))}
          >
            {phase === 'unreachable' && "Couldn't confirm · Check again"}
            {phase === 'failed' && "Couldn't save · Try again"}
            {!isRetry && (next?.label ?? 'Choose a tag')}
          </CommitButton>
        )
      }
    >
      <div inert={isLocked || undefined}>{body()}</div>
    </Layer>
  );
}
