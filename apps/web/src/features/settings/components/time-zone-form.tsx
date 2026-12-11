import type {Account} from '@wisp/contracts';
import {Check, Search} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {FailureAlert} from '@/components/shared/failure-alert';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {Input} from '@/components/ui/input';
import {useFailureReport} from '@/hooks/use-failure-report';
import {cn} from '@/utils/cn';

import {TIME_ZONE_SAVE_FAILED, useUpdateTimeZone} from '../api/use-patch-account';
import {matchesTimeZone, timeZoneOptions} from '../utils/time-zones';
import {useSettingsForm} from './use-settings-form';

const ROW = cn(CHOICE_ROW, 'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-3');

export function TimeZoneForm({currentTimeZone}: {currentTimeZone: Account['timeZone']}) {
  const {close} = useSettingsForm();
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const {updateTimeZone, isPending} = useUpdateTimeZone();
  const failure = useFailureReport(TIME_ZONE_SAVE_FAILED);
  const {trackOpen} = failure;
  useEffect(() => trackOpen(true), [trackOpen]);
  // Offsets are read as the form opens, so they match today's daylight saving time.
  const [options] = useState(() => timeZoneOptions(currentTimeZone));
  const shown = options.filter((option) => matchesTimeZone(option, query));

  // Open on the current zone, not the search field: phones keep the keyboard closed until it is tapped.
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
    current?.focus({preventScroll: true});
    current?.scrollIntoView({block: 'center'});
  }, []);

  const choose = async (timeZone: string) => {
    if (timeZone === currentTimeZone) return close();
    setSaving(timeZone);
    const reportFailure = failure.attempt();
    try {
      await updateTimeZone(timeZone);
      close();
    } catch (error) {
      reportFailure(error);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className='grid gap-3'>
      <p className='text-body-small text-muted-foreground'>
        Alerts that would arrive between 21:00 and 09:00 here wait until 09:00.
      </p>
      {failure.failed && <FailureAlert>{TIME_ZONE_SAVE_FAILED}</FailureAlert>}
      <label className='relative block'>
        <span className='sr-only'>Search time zones</span>
        <Search
          aria-hidden='true'
          className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground'
        />
        <Input
          type='search'
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder='Search by city or region'
          autoComplete='off'
          enterKeyHint='search'
          className='h-11 pl-9'
          data-testid='time-zone-search'
        />
      </label>
      {shown.length === 0 ? (
        <p className='px-4 py-8 text-center text-body-small text-muted-foreground'>
          No time zone called &quot;{query}&quot;
        </p>
      ) : (
        <ul ref={list} className={cn(CHOICE_LIST, '-mx-2')} aria-label='Time zones'>
          {shown.map((option) => {
            const isCurrent = option.value === currentTimeZone;
            return (
              <li key={option.value}>
                <button
                  type='button'
                  className={ROW}
                  aria-current={isCurrent || undefined}
                  disabled={isPending}
                  onClick={() => void choose(option.value)}
                >
                  <span aria-hidden='true'>{isCurrent && <Check className='size-4' />}</span>
                  <span className='min-w-0 truncate'>{option.label}</span>
                  <span className='numeric text-body-small text-muted-foreground'>
                    {saving === option.value ? 'Saving…' : option.offset}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
