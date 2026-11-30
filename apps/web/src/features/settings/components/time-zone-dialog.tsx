import type {Account} from '@wisp/contracts';
import {Check, Search} from 'lucide-react';
import {ReactElement, useMemo, useState} from 'react';

import {FailureAlert} from '@/components/shared/failure-alert';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {Input} from '@/components/ui/input';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {useFailureReport} from '@/hooks/use-failure-report';
import {cn} from '@/utils/cn';

import {TIME_ZONE_SAVE_FAILED, useUpdateTimeZone} from '../api/use-patch-account';
import {matchesTimeZone, timeZoneOptions} from '../utils/time-zones';

const ROW = cn(CHOICE_ROW, 'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-3');

type TimeZoneDialogProps = {
  trigger: ReactElement;
  currentTimeZone: Account['timeZone'];
};

export function TimeZoneDialog({currentTimeZone, trigger}: TimeZoneDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const {updateTimeZone, isPending} = useUpdateTimeZone();
  const failure = useFailureReport(TIME_ZONE_SAVE_FAILED);
  // Offsets are read when the sheet opens, so they match today's daylight saving time.
  const options = useMemo(
    () => (isOpen ? timeZoneOptions(currentTimeZone) : []),
    [currentTimeZone, isOpen],
  );
  const shown = options.filter((option) => matchesTimeZone(option, query));

  const handleOpenChange = (open: boolean) => {
    if (open) setQuery('');
    failure.trackOpen(open);
    setIsOpen(open);
  };

  // Open on the current zone, not the search field: phones keep the keyboard closed until it is tapped.
  const focusCurrent = (event: Event) => {
    event.preventDefault();
    const current = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
      '[aria-current="true"]',
    );
    current?.focus({preventScroll: true});
    current?.scrollIntoView({block: 'center'});
  };

  const choose = async (timeZone: string) => {
    if (timeZone === currentTimeZone) {
      handleOpenChange(false);
      return;
    }
    setSaving(timeZone);
    const reportFailure = failure.attempt();
    try {
      await updateTimeZone(timeZone);
      handleOpenChange(false);
    } catch (error) {
      reportFailure(error);
    } finally {
      setSaving(null);
    }
  };

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={handleOpenChange}>
      <ResponsiveDialogTrigger asChild>{trigger}</ResponsiveDialogTrigger>
      <ResponsiveDialogContent
        dismiss='close'
        className='sm:max-w-lg'
        onOpenAutoFocus={focusCurrent}
      >
        <ResponsiveDialogHeader className='px-4 text-start md:px-0'>
          <ResponsiveDialogTitle>Time zone</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Alerts that would arrive between 21:00 and 09:00 here wait until 09:00.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className='flex h-[min(60dvh,--spacing(112))] min-h-0 flex-col px-4 pb-[calc(--spacing(4)+env(safe-area-inset-bottom))] md:px-0 md:pb-0'>
          {failure.failed && <FailureAlert className='mb-2'>{TIME_ZONE_SAVE_FAILED}</FailureAlert>}
          <label className='relative mb-2 block'>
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
          <ScrollArea type='auto' className='-mx-2 min-h-0 flex-1'>
            {shown.length === 0 ? (
              <p className='px-4 py-8 text-center text-body-small text-muted-foreground'>
                No time zone called &quot;{query}&quot;
              </p>
            ) : (
              // Clear of the scrollbar on the right, so it never touches a row.
              <ul className={cn(CHOICE_LIST, 'pr-5 pl-2')} aria-label='Time zones'>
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
          </ScrollArea>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
