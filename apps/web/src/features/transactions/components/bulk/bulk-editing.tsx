import {BANK_TRANSACTION_BULK_MAX_IDS} from '@wisp/contracts';
import {CircleCheck, CircleSlash2, Shapes, Tag} from 'lucide-react';
import {
  type Dispatch,
  type ReactNode,
  type Ref,
  type SetStateAction,
  useEffect,
  useRef,
} from 'react';

import {BarAction, SelectionBar} from '@/components/core/selection-bar';
import {WidestLabel} from '@/components/core/widest-label';
import {useIsOnline} from '@/hooks/use-connection';
import {offlineReason} from '@/utils/offline-reason';

import type {BulkSave} from '../../hooks/use-bulk-edit';
import type {BulkEdit} from '../../utils/bulk-edits';
import {correctionFailure} from '../../utils/details';
import {type BulkDraft, type BulkPicks, type BulkStep, allLeftOut, newDraft} from './bulk-draft';
import {BulkSheet} from './bulk-sheet';

export type BulkSheetState = {
  visit: number;
  open: boolean;
  draft: BulkDraft;
  opener: HTMLElement;
};

const WAITING: Partial<Record<BulkSave['phase'], string>> = {
  saving: 'Saving…',
  checking: 'Checking…',
};

function SaveSaid({phase}: {phase: BulkSave['phase']}) {
  const waiting = WAITING[phase];
  return (
    <p role={waiting ? 'status' : 'alert'} className='sr-only'>
      {waiting ?? correctionFailure('unreachable')}
    </p>
  );
}

type BulkEditingProps = {
  isPicking: boolean;
  picks: BulkPicks;
  save: BulkSave;
  sheet: BulkSheetState | null;
  onSheet: Dispatch<SetStateAction<BulkSheetState | null>>;
  onAll: () => void;
  onNone: () => void;
  onEnd: () => void;
  onTooMany: () => void;
  cancelRef: Ref<HTMLButtonElement>;
};

export function BulkEditing({
  isPicking,
  picks,
  save,
  sheet,
  onSheet,
  onAll,
  onNone,
  onEnd,
  onTooMany,
  cancelRef,
}: BulkEditingProps) {
  const online = useIsOnline();
  const isLocked = save.sent !== null;
  const isSheetOpen = sheet?.open ?? false;
  const followsList = !isLocked && isSheetOpen && picks.filters && sheet?.draft.filters;
  const draft = sheet && (followsList ? {...sheet.draft, ...picks} : sheet.draft);
  const wasLocked = useRef(false);
  useEffect(() => {
    // eslint-disable-next-line no-restricted-properties -- asks whether focus was lost, not where to return it
    const isFocusLost = document.activeElement === document.body;
    if (wasLocked.current && !isLocked && isPicking && !isSheetOpen && isFocusLost)
      sheet?.opener.focus({preventScroll: true});
    wasLocked.current = isLocked;
  }, [isLocked, isPicking, isSheetOpen, sheet]);

  const isTooMany = !picks.filters && picks.selected > BANK_TRANSACTION_BULK_MAX_IDS;
  const open = (step: BulkStep, opener: HTMLElement) => {
    if (isTooMany) return onTooMany();
    save.forgetFailure();
    onSheet((last) => ({
      visit: (last?.visit ?? 0) + 1,
      open: true,
      draft: newDraft(picks, step),
      opener,
    }));
  };
  const changeSheet = (visit: number, change: (now: BulkSheetState) => Partial<BulkSheetState>) =>
    onSheet((now) => (now?.visit === visit ? {...now, ...change(now)} : now));
  const shown = draft && (isSheetOpen || isLocked) ? draft : picks;
  const disabled = picks.selected === 0;
  const countAgain = allLeftOut(picks);
  const isUnconfirmed = save.phase === 'unreachable';
  const sentLine = ({selected}: BulkEdit) => {
    if (isUnconfirmed && !online) return offlineReason('check');
    return `${selected.toLocaleString()} ${save.phase === 'saving' ? 'selected' : 'not confirmed'}`;
  };
  const actionOf = (kind: BulkEdit['kind'], step: BulkStep, icon: ReactNode, label: ReactNode) => {
    if (save.sent && save.sent.kind !== kind)
      return (
        <BarAction disabled icon={icon}>
          {label}
        </BarAction>
      );
    if (save.sent && isUnconfirmed)
      return (
        <BarAction
          icon={icon}
          now='Check again'
          unavailable={!online}
          onClick={online ? save.check : undefined}
        >
          {label}
        </BarAction>
      );
    if (save.sent)
      return (
        <BarAction busy icon={icon} now={WAITING[save.phase]}>
          {label}
        </BarAction>
      );
    return (
      <BarAction
        disabled={disabled}
        unavailable={isTooMany}
        aria-haspopup='dialog'
        icon={icon}
        onClick={(event) => open(step, event.currentTarget)}
      >
        {label}
      </BarAction>
    );
  };
  return (
    <>
      {isPicking && (
        <SelectionBar
          label='Selected transactions'
          selected={shown.selected}
          matching={shown.matching}
          isAll={picks.filters !== null}
          onAll={onAll}
          onNone={onNone}
          cancelRef={cancelRef}
          isCancelDisabled={isLocked && !isUnconfirmed}
          onCancel={() => {
            save.giveUp();
            onEnd();
          }}
          reason={online ? undefined : offlineReason('save')}
          sent={save.sent ? sentLine(save.sent) : undefined}
        >
          {actionOf('category', 'category', <Shapes aria-hidden />, 'Category')}
          {actionOf('tags', 'tags', <Tag aria-hidden />, 'Tag')}
          {actionOf(
            'totals',
            'totals',
            countAgain ? <CircleCheck aria-hidden /> : <CircleSlash2 aria-hidden />,
            <WidestLabel labels={['Leave out', 'Count again']} className='justify-items-start'>
              {countAgain ? 'Count again' : 'Leave out'}
            </WidestLabel>,
          )}
        </SelectionBar>
      )}
      {isPicking && isLocked && !isSheetOpen && <SaveSaid phase={save.phase} />}
      {sheet && draft && (
        <BulkSheet
          key={sheet.visit}
          draft={draft}
          open={isSheetOpen}
          opener={sheet.opener}
          save={save}
          onChange={(change) =>
            changeSheet(sheet.visit, (now) => ({draft: {...now.draft, ...change}}))
          }
          onSave={(edit) => {
            changeSheet(sheet.visit, () => ({draft: {...draft, saves: draft.saves + 1}}));
            save.save(edit);
          }}
          onClose={() => changeSheet(sheet.visit, () => ({open: false}))}
        />
      )}
    </>
  );
}
