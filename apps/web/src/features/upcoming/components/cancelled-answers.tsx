import type {RecurringSeries} from '@wisp/contracts';
import {useRef} from 'react';

import {Button} from '@/components/core/button';
import {placeOf, useRetry} from '@/components/core/use-retry';
import {useIsOnline} from '@/hooks/use-connection';

import type {SeriesUpdates} from '../api/use-update-recurring-series';
import {type Cancelling, cancelled, goesOn} from '../utils/cancelling';

type AnswersProps = {series: RecurringSeries; asOf: string; updates: SeriesUpdates};

export function CancelledAnswers({series, asOf, updates}: AnswersProps) {
  return (
    <>
      <CancelAnswer change={cancelled(series, asOf)} updates={updates}>
        It was the last one
      </CancelAnswer>
      <CancelAnswer change={goesOn(series)} updates={updates}>
        It goes on after all
      </CancelAnswer>
    </>
  );
}

const placeAfterQuestion = (button: HTMLElement) =>
  placeOf(button.closest<HTMLElement>('li, [data-paid-since]')!);

export function CancelAnswer({
  change,
  updates: {update, isPending, saving},
  children,
}: {
  change: Cancelling;
  updates: SeriesUpdates;
  children: string;
}) {
  const isOnline = useIsOnline();
  const button = useRef<HTMLButtonElement>(null);
  const {retry: save} = useRetry(button, () => update(change), placeAfterQuestion);
  const isSaving = saving?.kind === 'cancelled' && (saving.on === null) === (change.on === null);
  return (
    <Button
      ref={button}
      variant='text'
      busy={isSaving}
      busyLabel='Saving…'
      disabled={!isOnline || (isPending && !isSaving)}
      onClick={save}
    >
      {children}
    </Button>
  );
}
