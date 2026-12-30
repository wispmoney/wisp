import type {Account} from '@wisp/contracts';
import {useMemo, useState} from 'react';

import {notice} from '@/components/core/notice';
import {SettingsPickerRow} from '@/components/shared/settings-picker-row';
import {wasToasted} from '@/utils/api';
import {formatTimeZone, matchesTimeZone, timeZoneOptions} from '@/utils/time-zones';

import {TIME_ZONE_SAVE_FAILED, useUpdateTimeZone} from '../api/use-patch-account';

export function TimeZoneRow({timeZone}: {timeZone: Account['timeZone']}) {
  const {updateTimeZone, isPending} = useUpdateTimeZone();
  const [query, setQuery] = useState('');
  const zones = useMemo(() => timeZoneOptions(timeZone), [timeZone]);

  const choose = async (next: string) => {
    if (next === timeZone) return;
    try {
      await updateTimeZone(next);
    } catch (error) {
      if (!wasToasted(error)) notice.failure(TIME_ZONE_SAVE_FAILED);
    }
  };

  return (
    <SettingsPickerRow
      setting='time-zone'
      label='Time zone'
      value={formatTimeZone(timeZone)}
      saving={isPending}
      description='Reminders, notifications and the times in emails follow this time zone.'
      search={{
        label: 'Search by city or region',
        what: 'time zone',
        help: 'Try a large city nearby.',
      }}
      items={zones
        .filter((zone) => matchesTimeZone(zone, query))
        .map(({value, label, offset}) => ({value, label, note: offset}))}
      chosen={timeZone}
      onQueryChange={setQuery}
      onChoose={(next) => void choose(next)}
    />
  );
}
