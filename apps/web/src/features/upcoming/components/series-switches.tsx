import type {RecurringSeries} from '@wisp/contracts';
import {format} from 'date-fns';

import {PropertyGroup} from '@/components/core/property-row';
import {Switch} from '@/components/core/switch';
import {useIsOnline} from '@/hooks/use-connection';
import {parseCalendarDate} from '@/utils/month';
import {saveFailureTexts} from '@/utils/save-failure';

import {type SeriesChange, type SeriesUpdates, failureOf} from '../api/use-update-recurring-series';
import {cancelled, goesOn} from '../utils/cancelling';

const OFFLINE = 'Offline\u00a0· Connect to change this';

const monthYear = (date: string) => format(parseCalendarDate(date), 'MMM yyyy');

export function SeriesSwitches({
  series,
  asOf,
  updates: {update, isPending, saving, failed},
}: {
  series: RecurringSeries;
  asOf: string;
  updates: SeriesUpdates;
}) {
  const isOnline = useIsOnline();
  const {key, continuation} = series;
  const isBill = series.direction === 'EXPENSE';

  const row = (
    label: string,
    detail: string,
    isOn: boolean,
    changeTo: (on: boolean) => SeriesChange,
  ) => {
    const {kind} = changeTo(!isOn);
    const isSaving = saving?.kind === kind;
    const failures = [true, false].flatMap((on) => saveFailureTexts(failureOf(changeTo(on))));
    return (
      <Switch
        label={label}
        detail={detail}
        checked={isSaving ? !isOn : isOn}
        saving={isSaving}
        disabled={isPending && !isSaving}
        whyOff={isOnline || isSaving ? undefined : OFFLINE}
        failure={{
          text: failed?.change.kind === kind ? failed.text : undefined,
          room: [...new Set(failures)] as [string, ...string[]],
        }}
        onCheckedChange={(on) => void update(changeTo(on))}
      />
    );
  };

  return (
    <PropertyGroup>
      {row(
        isBill ? 'Hide from recurring bills and totals' : 'Hide from recurring income and totals',
        "It goes on, but isn't counted as recurring",
        series.hidden,
        (hidden) => ({kind: 'hidden', key, hidden}),
      )}
      {isBill &&
        row(
          'I cancelled this',
          'It has ended, and no payment is expected',
          series.cancellation !== null,
          (on) => (on ? cancelled(series, asOf) : goesOn(series)),
        )}
      {continuation &&
        row(
          `Count ${continuation.previousName} as the same payment`,
          `Paid from ${monthYear(continuation.previousFirstDate)} to ${monthYear(continuation.previousLastDate)}`,
          continuation.linked,
          (linked) => ({kind: 'linked', key, linked, previousName: continuation.previousName}),
        )}
    </PropertyGroup>
  );
}
