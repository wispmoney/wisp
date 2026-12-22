import {BANK_TRANSACTION_BULK_MAX_IDS} from '@wisp/contracts';
import {CircleCheck, CircleSlash2, RotateCw, Shapes, Tag} from 'lucide-react';
import {type Dispatch, type Ref, type SetStateAction, useEffect, useRef} from 'react';

import {BarAction, BarState, SelectionBar} from '@/components/core/selection-bar';
import {useIsOnline} from '@/hooks/use-connection';

import type {BulkSave} from '../../hooks/use-bulk-edit';
import {correctionFailure} from '../../utils/details';
import {type BulkDraft, type BulkPicks, type BulkStep, allLeftOut, newDraft} from './bulk-draft';
import {BulkSheet} from './bulk-sheet';

export type BulkSheetState = {
  visit: number;
  open: boolean;
  draft: BulkDraft;
  opener: HTMLElement;
};

function shareBarHeight(wrapper: HTMLDivElement) {
  const {style} = document.body;
  const bar = wrapper.firstElementChild as HTMLElement;
  const observer = new ResizeObserver(() =>
    style.setProperty('--spacing-bar-height', `${bar.offsetHeight}px`),
  );
  observer.observe(bar);
  return () => {
    observer.disconnect();
    style.removeProperty('--spacing-bar-height');
  };
}

function SaveState({
  save,
  isSheetOpen,
  ref,
}: {
  save: BulkSave;
  isSheetOpen: boolean;
  ref: Ref<HTMLButtonElement>;
}) {
  const online = useIsOnline();
  const busy = save.phase !== 'unreachable';
  const label = () => {
    if (save.phase === 'checking') return 'Checking…';
    if (busy) return 'Saving…';
    return online ? "Couldn't confirm\u00a0· Check\u00a0again" : 'Offline\u00a0· Connect to check';
  };
  return (
    <>
      <BarState
        ref={ref}
        icon={<RotateCw aria-hidden />}
        busy={busy}
        unavailable={!busy && !online}
        onPress={save.check}
      >
        {label()}
      </BarState>
      {!isSheetOpen && (
        <p role={busy ? 'status' : 'alert'} className='sr-only'>
          {busy ? label() : correctionFailure('unreachable')}
        </p>
      )}
    </>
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
  const saveState = useRef<HTMLButtonElement>(null);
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
  const disabled = picks.selected === 0 || !online;
  const countAgain = allLeftOut(picks);
  const action = (step: BulkStep) => ({
    disabled,
    unavailable: isTooMany,
    'aria-haspopup': 'dialog' as const,
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => open(step, event.currentTarget),
  });
  return (
    <>
      {isPicking && (
        <div ref={shareBarHeight} data-selection-bar className='contents'>
          <SelectionBar
            label='Selected transactions'
            selected={save.sent?.selected ?? shown.selected}
            matching={shown.matching}
            isAll={picks.filters !== null}
            onAll={onAll}
            onNone={onNone}
            cancelRef={cancelRef}
            isCancelDisabled={isLocked && save.phase !== 'unreachable'}
            onCancel={() => {
              save.giveUp();
              onEnd();
            }}
            instead={
              isLocked && <SaveState ref={saveState} save={save} isSheetOpen={isSheetOpen} />
            }
          >
            <BarAction icon={<Shapes aria-hidden />} {...action('category')}>
              Category
            </BarAction>
            <BarAction icon={<Tag aria-hidden />} {...action('tags')}>
              Tag
            </BarAction>
            <BarAction
              icon={countAgain ? <CircleCheck aria-hidden /> : <CircleSlash2 aria-hidden />}
              {...action('totals')}
            >
              <span className='grid justify-items-start *:col-start-1 *:row-start-1'>
                <span className={countAgain ? undefined : 'invisible'}>Count again</span>
                <span className={countAgain ? 'invisible' : undefined}>Leave out</span>
              </span>
            </BarAction>
          </SelectionBar>
        </div>
      )}
      {sheet && draft && (
        <BulkSheet
          key={sheet.visit}
          draft={draft}
          open={isSheetOpen}
          opener={sheet.opener}
          save={save}
          saveState={saveState}
          onChange={(change) =>
            changeSheet(sheet.visit, (now) => ({draft: {...now.draft, ...change(now.draft)}}))
          }
          onSave={(edit) => {
            changeSheet(sheet.visit, () => ({draft}));
            save.save(edit);
          }}
          onClose={() => changeSheet(sheet.visit, () => ({open: false}))}
        />
      )}
    </>
  );
}
