import type {RecurringSeries} from '@wisp/contracts';
import {type ReactNode, useRef} from 'react';

import {Button} from '@/components/core/button';
import {placeOf, useRetry} from '@/components/core/use-retry';
import {useIsOnline} from '@/hooks/use-connection';
import {cn} from '@/utils/cn';

import type {SeriesUpdates} from '../api/use-update-recurring-series';
import {type SeriesChange, goesOn, isAskedOn, wasTheLast} from '../utils/series-change';
import {OFFLINE} from '../utils/words';

export function CancelledAnswers({
  series,
  updates,
}: {
  series: RecurringSeries;
  updates: SeriesUpdates;
}) {
  return (
    <Answers>
      <CancelAnswer change={wasTheLast(series)} updates={updates}>
        It was the last one
      </CancelAnswer>
      <CancelAnswer change={goesOn(series)} updates={updates}>
        It goes on after all
      </CancelAnswer>
    </Answers>
  );
}

export function Answers({children}: {children: ReactNode}) {
  const isOnline = useIsOnline();
  return (
    <span className='grid items-center *:col-start-1 *:row-start-1'>
      <span className={cn('flex flex-wrap gap-x-6', !isOnline && 'invisible')}>{children}</span>
      <span
        aria-hidden={isOnline}
        className={cn('text-detail text-ink-quiet', isOnline && 'invisible')}
      >
        {OFFLINE}
      </span>
    </span>
  );
}

const placeAfterQuestion = (button: HTMLElement) =>
  placeOf(button.closest<HTMLElement>('li, [data-paid-since]')!);

export function CancelAnswer({
  change,
  updates: {update, isPending, saving, failedAnswer},
  children,
}: {
  change: SeriesChange;
  updates: SeriesUpdates;
  children: string;
}) {
  const isOnline = useIsOnline();
  const button = useRef<HTMLButtonElement>(null);
  const isOwn = (other: SeriesChange | null | undefined) =>
    other?.kind === change.kind && isAskedOn(other) === isAskedOn(change);
  const failed = failedAnswer && isOwn(failedAnswer) ? failedAnswer : null;
  const {retry: save} = useRetry(
    button,
    () => update(failed ?? change, 'answer'),
    placeAfterQuestion,
  );
  const isSaving = saving?.place === 'answer' && isOwn(saving.change);
  return (
    <Button
      ref={button}
      variant='text'
      busy={isSaving}
      busyLabel='Saving…'
      failed={failed !== null}
      disabled={!isOnline || (isPending && !isSaving)}
      onClick={save}
    >
      {children}
    </Button>
  );
}
