import type {Account} from '@wisp/contracts';
import {Check} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {SearchInput} from '@/components/shared/search-input';
import {SettingsPickerRow} from '@/components/shared/settings-picker-row';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {ScrollArea} from '@/components/ui/scroll-area';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';
import {formatTimeZone, matchesTimeZone, timeZoneOptions} from '@/utils/time-zones';

import {TIME_ZONE_SAVE_FAILED, useUpdateTimeZone} from '../api/use-patch-account';

const ROW = cn(CHOICE_ROW, 'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-3');

export function TimeZoneRow({timeZone}: {timeZone: Account['timeZone']}) {
  const {updateTimeZone, isPending} = useUpdateTimeZone();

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
      id='setting-time-zone'
      label='Time zone'
      value={<span data-testid='account-time-zone'>{formatTimeZone(timeZone)}</span>}
      saving={isPending}
      description='Reminders, alerts and the times in emails follow this time zone.'
      data-testid='edit-time-zone-button'
    >
      {(close) => (
        <TimeZoneChoices
          current={timeZone}
          onPick={(next) => {
            close();
            void choose(next);
          }}
        />
      )}
    </SettingsPickerRow>
  );
}

function TimeZoneChoices({current, onPick}: {current: string; onPick: (timeZone: string) => void}) {
  const [query, setQuery] = useState('');
  const [options] = useState(() => timeZoneOptions(current));
  const shown = options.filter((option) => matchesTimeZone(option, query));

  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block: 'center'});
  }, []);

  return (
    <>
      <SearchInput
        variant='panel'
        value={query}
        onValueChange={setQuery}
        placeholder='Search by city or region'
        aria-label='Search time zones'
        autoComplete='off'
        enterKeyHint='search'
        wrapperClassName='-mx-3'
        data-testid='time-zone-search'
      />
      {shown.length === 0 ? (
        <p className='flex-1 px-4 py-8 text-center text-body-small text-balance text-muted-foreground'>
          No time zone called &quot;{query}&quot;
        </p>
      ) : (
        <ScrollArea key={query} type='auto' className='-mx-3 min-h-0 flex-1 short:flex-none'>
          <ul ref={list} className={cn(CHOICE_LIST, 'px-1')} aria-label='Time zones'>
            {shown.map((option) => {
              const isCurrent = option.value === current;
              return (
                <li key={option.value}>
                  <button
                    type='button'
                    className={ROW}
                    aria-current={isCurrent || undefined}
                    onClick={() => onPick(option.value)}
                  >
                    <span aria-hidden='true'>{isCurrent && <Check className='size-4' />}</span>
                    <span className='min-w-0 truncate'>{option.label}</span>
                    <span className='numeric text-body-small text-muted-foreground'>
                      {option.offset}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </ScrollArea>
      )}
    </>
  );
}
