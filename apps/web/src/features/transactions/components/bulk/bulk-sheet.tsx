import type {BankTransactionBulkCategoryPreview} from '@wisp/contracts';
import {useEffect, useRef} from 'react';

import {Layer} from '@/components/core/layer';
import {CommitButton} from '@/components/shared/commit-button';

import {useBulkCategoryPreview} from '../../api/use-bulk-category-preview';
import type {BulkSave} from '../../hooks/use-bulk-edit';
import type {BulkEdit} from '../../utils/bulk-edits';
import {correctionFailure} from '../../utils/details';
import {transactionCount} from '../../utils/lines';
import {CategoryStep} from '../details/category-step';
import {type BulkDraft, type BulkStep, similarToChange} from './bulk-draft';
import {BulkReviewStep} from './review-step';
import {BulkTagStep, TaggedNote} from './tag-step';
import {BulkTotalsStep} from './totals-step';

const TITLES: Record<BulkStep, string> = {
  category: 'Change category',
  review: 'Review changes',
  tags: 'Add a tag',
  totals: 'In totals',
};

function pending(
  draft: BulkDraft,
  preview: BankTransactionBulkCategoryPreview | undefined,
): {label: string; edit: BulkEdit} | null {
  const {selection, selected, step, category, tag, leaveOut} = draft;
  const count = transactionCount(selected);
  const picked = preview?.selected ?? selected;
  const similar = similarToChange(draft, preview).length;
  switch (step) {
    case 'category':
      return null;
    case 'review':
      return {
        label: `Update ${transactionCount(picked + similar)}`,
        edit: {
          kind: 'category',
          selection,
          selected: picked,
          category: category!,
          scope: similar > 0 ? 'ALL' : 'SELECTED',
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
  onChange,
  onSave,
  onClose,
}: {
  draft: BulkDraft;
  open: boolean;
  opener: HTMLElement;
  save: BulkSave;
  onChange: (change: Partial<BulkDraft>) => void;
  onSave: (edit: BulkEdit) => void;
  onClose: () => void;
}) {
  const {phase} = save;
  const isLocked = save.sent !== null;
  const {step, category, selection, selected} = draft;
  const now = useRef({isShown: false, draft});
  useEffect(() => {
    now.current = {isShown: open, draft};
    return () => {
      now.current.isShown = false;
    };
  }, [open, draft]);
  const preview = useBulkCategoryPreview(
    step === 'review' && category ? {...selection, category} : null,
    selected,
  );
  const change = (next: Partial<BulkDraft>) => {
    save.forgetFailure();
    onChange(next);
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
            latest={() => now.current}
            onChoose={(chosen) => change({tag: chosen})}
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
      fillsPhone={step !== 'totals'}
      title={TITLES[step]}
      opener={opener}
      onClose={onClose}
      onBack={step === 'review' && !isLocked ? () => change({step: 'category'}) : undefined}
      footer={
        step !== 'category' && (
          <>
            {step === 'tags' && <TaggedNote draft={draft} />}
            <CommitButton
              action={phase === 'unreachable' ? 'check' : 'save'}
              busy={busy}
              busyLabel={phase === 'checking' ? 'Checking…' : 'Saving…'}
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
          </>
        )
      }
    >
      <div inert={isLocked || undefined}>{body()}</div>
    </Layer>
  );
}
