import type {BankTransactionBulkCategoryPreview} from '@wisp/contracts';

import {Layer} from '@/components/core/layer';
import {useBulkCategoryPreview} from '@/features/banking/api/use-bulk-category-preview';

import type {BulkSave} from '../../hooks/use-bulk-edit';
import type {BulkEdit} from '../../utils/bulk-edits';
import {correctionFailure} from '../../utils/details';
import {countLabel} from '../../utils/lines';
import {CommitButton} from '../details/commit-button';
import type {BulkDraft, BulkStep} from './bulk-draft';
import {BulkCategoryStep, BulkReviewStep} from './category-steps';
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
  onChange,
  onClose,
}: {
  draft: BulkDraft;
  open: boolean;
  opener: HTMLElement | null;
  save: BulkSave;
  onChange: (change: Partial<BulkDraft>) => void;
  onClose: () => void;
}) {
  const {phase} = save;
  const isLocked = save.sent !== null;
  const {step, category, selection} = draft;
  const preview = useBulkCategoryPreview(
    step === 'review' && category ? {...selection, category} : null,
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
          <BulkCategoryStep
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
        return <BulkTagStep draft={draft} onChoose={(tag) => change({tag})} />;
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
      onClose={onClose}
      onBack={step === 'review' && !isLocked ? () => change({step: 'category'}) : undefined}
      footer={
        step !== 'category' && (
          <CommitButton
            action={phase === 'unreachable' ? 'check' : 'save'}
            busy={busy}
            busyLabel={phase === 'checking' ? 'Checking…' : 'Saving…'}
            isRetry={isRetry}
            disabled={!next || (step === 'review' && preview.isPending && !isLocked)}
            failure={correctionFailure(phase)}
            onClick={() => (phase === 'unreachable' ? save.check() : save.save(next!.edit))}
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
