import {CircleCheck, CircleSlash2, RotateCw, Shapes, Tag} from 'lucide-react';
import {type Ref, useState} from 'react';

import {BarAction, SelectionBar} from '@/components/core/selection-bar';
import {useIsOnline} from '@/hooks/use-connection';

import type {BulkSave} from '../../hooks/use-bulk-edit';
import {correctionFailure} from '../../utils/details';
import {type BulkDraft, type BulkPicks, type BulkStep, allLeftOut, newDraft} from './bulk-draft';
import {BulkSheet} from './bulk-sheet';

export type BulkSheetState = {open: boolean; draft: BulkDraft; opener: HTMLElement | null};

function SaveState({save, isSheetOpen}: {save: BulkSave; isSheetOpen: boolean}) {
  const online = useIsOnline();
  const busy = save.phase !== 'unreachable';
  const label = () => {
    if (save.phase === 'checking') return 'Checking…';
    if (busy) return 'Saving…';
    return online ? "Couldn't confirm · Check again" : 'Offline · Connect to check';
  };
  return (
    <>
      <BarAction
        icon={<RotateCw aria-hidden />}
        className='text-balance whitespace-normal'
        busy={busy}
        aria-disabled={busy || undefined}
        disabled={!busy && !online}
        onClick={busy ? undefined : save.check}
      >
        {label()}
      </BarAction>
      {!isSheetOpen && (
        <p role={busy ? 'status' : 'alert'} className='sr-only'>
          {busy ? label() : correctionFailure('unreachable')}
        </p>
      )}
    </>
  );
}

export function BulkEditing({
  isPicking,
  picks,
  total,
  isAllMatching,
  save,
  sheet,
  onSheet,
  onAll,
  onNone,
  onEnd,
  cancelRef,
}: {
  isPicking: boolean;
  picks: BulkPicks;
  total: number;
  isAllMatching: boolean;
  save: BulkSave;
  sheet: BulkSheetState | null;
  onSheet: (sheet: BulkSheetState | null) => void;
  onAll: () => void;
  onNone: () => void;
  onEnd: () => void;
  cancelRef: Ref<HTMLButtonElement>;
}) {
  const online = useIsOnline();
  const isSheetOpen = sheet?.open ?? false;
  const [visit, setVisit] = useState(0);
  const open = (step: BulkStep, opener: HTMLElement) => {
    save.forgetFailure();
    setVisit((current) => current + 1);
    onSheet({open: true, draft: newDraft(picks, step), opener});
  };
  const count = save.sent?.selected ?? (isSheetOpen ? sheet!.draft.selected : picks.selected);
  const nothingPicked = picks.selected === 0;
  const disabled = nothingPicked || !online;
  const countAgain = allLeftOut(picks);
  return (
    <>
      {isPicking && (
        <div data-selection-bar className='contents'>
          <SelectionBar
            label='Selected transactions'
            count={`${count.toLocaleString()} selected`}
            cancelRef={cancelRef}
            cancel={{
              label: 'Cancel selection',
              disabled: save.sent !== null && save.phase !== 'unreachable',
              onPress: () => {
                save.giveUp();
                onEnd();
              },
            }}
            more={
              isAllMatching
                ? {label: 'Clear', onPress: onNone}
                : {label: `All ${total.toLocaleString()}`, onPress: onAll}
            }
            instead={save.sent && <SaveState save={save} isSheetOpen={isSheetOpen} />}
          >
            <BarAction
              icon={<Shapes aria-hidden />}
              disabled={disabled}
              aria-haspopup='dialog'
              onClick={(event) => open('category', event.currentTarget)}
            >
              Category
            </BarAction>
            <BarAction
              icon={<Tag aria-hidden />}
              disabled={disabled}
              aria-haspopup='dialog'
              onClick={(event) => open('tags', event.currentTarget)}
            >
              Tag
            </BarAction>
            <BarAction
              icon={countAgain ? <CircleCheck aria-hidden /> : <CircleSlash2 aria-hidden />}
              disabled={disabled}
              aria-haspopup='dialog'
              onClick={(event) => open('totals', event.currentTarget)}
            >
              <span className='grid justify-items-start *:col-start-1 *:row-start-1'>
                <span className={countAgain ? undefined : 'invisible'}>Count again</span>
                <span className={countAgain ? 'invisible' : undefined}>Leave out</span>
              </span>
            </BarAction>
          </SelectionBar>
        </div>
      )}
      {sheet && (
        <BulkSheet
          key={visit}
          draft={sheet.draft}
          open={sheet.open}
          opener={sheet.opener}
          save={save}
          onChange={(change) => onSheet({...sheet, draft: {...sheet.draft, ...change}})}
          onClose={() => onSheet({...sheet, open: false})}
        />
      )}
    </>
  );
}
