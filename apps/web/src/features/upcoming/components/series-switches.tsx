import type {RecurringSeries} from '@wisp/contracts';

import {PropertyGroup} from '@/components/core/property-row';
import {Switch} from '@/components/core/switch';
import {useIsOnline} from '@/hooks/use-connection';
import {withoutIbans} from '@/utils/account-numbers';

import type {SeriesUpdates} from '../api/use-update-recurring-series';
import {type SeriesChange, cancel, goesOn, hide, isAskedOn, link} from '../utils/series-change';
import {OFFLINE, monthYear} from '../utils/words';

export function SeriesSwitches({
  series,
  asOf,
  updates: {update, isPending, saving, failures},
}: {
  series: RecurringSeries;
  asOf: string;
  updates: SeriesUpdates;
}) {
  const isOnline = useIsOnline();
  const {continuation} = series;
  const isBill = series.direction === 'EXPENSE';

  const row = (
    label: string,
    detail: string,
    isOn: boolean,
    changeTo: (on: boolean) => SeriesChange,
  ) => {
    const {kind} = changeTo(!isOn);
    const own = saving?.place === kind ? saving.change : null;
    return (
      <Switch
        label={label}
        detail={detail}
        checked={own ? isAskedOn(own) : isOn}
        saving={own !== null}
        disabled={isPending && !own}
        lineRoom={OFFLINE}
        whyOff={isOnline || own ? undefined : OFFLINE}
        failure={failures[kind].inPlace}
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
        (on) => hide(series, on),
      )}
      {isBill &&
        row(
          'I cancelled this',
          'It has ended, and no payment is expected',
          series.cancellation !== null,
          (on) => (on ? cancel(series, asOf) : goesOn(series)),
        )}
      {continuation &&
        row(
          `Count ${withoutIbans(continuation.previousName)} as the same payment`,
          `Paid from ${monthYear(continuation.previousFirstDate)} to ${monthYear(continuation.previousLastDate)}`,
          continuation.linked,
          (on) => link(series, on),
        )}
    </PropertyGroup>
  );
}
