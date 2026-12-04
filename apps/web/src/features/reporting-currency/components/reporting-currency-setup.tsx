import type {ReportingCurrency} from '@wisp/contracts';
import {ChevronDown, RefreshCw} from 'lucide-react';
import {useEffect, useId, useState} from 'react';

import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {useFailureReport} from '@/hooks/use-failure-report';
import {cn} from '@/utils/cn';

import {
  CURRENCY_SAVE_FAILED,
  useChooseReportingCurrency,
} from '../api/use-choose-reporting-currency';
import {useReportingCurrency} from '../api/use-reporting-currency';
import {currencyLabel} from '../utils/currency-names';
import {CurrencyList} from './currency-list';

const codeList = (codes: string[]) =>
  codes.length < 2
    ? codes.join('')
    : `${codes.slice(0, -1).join(', ')} and ${codes[codes.length - 1]}`;

/**
 * The question which currency totals use: once, while the owner's accounts hold several and none is chosen, and again
 * when Wisp can no longer convert into the chosen one.
 */
export function ReportingCurrencySetup({className}: {className?: string}) {
  const {data: settings} = useReportingCurrency();
  if (!settings?.setupRequired) return null;
  return <SetupCard settings={settings} className={className} />;
}

function pickerHint(selected: string | null, suggested: boolean) {
  if (selected === null) return 'Choose a currency before saving.';
  if (suggested) return 'Suggested from your recent transactions.';
  return null;
}

function SetupCard({settings, className}: {settings: ReportingCurrency; className?: string}) {
  const headingId = useId();
  const hintId = useId();
  // What the owner picked; until they touch the picker, the saved or suggested currency, which a refetch may change.
  const [picked, setPicked] = useState<{value: string | null} | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const {choose, isPending} = useChooseReportingCurrency();
  const failure = useFailureReport(CURRENCY_SAVE_FAILED);
  const {trackOpen} = failure;
  useEffect(() => trackOpen(true), [trackOpen]);
  // A currency Wisp can't convert into any more is never offered, so it isn't preselected either.
  const current = settings.currencyUnavailable ? null : settings.currency;
  const selected = picked ? picked.value : (current ?? settings.suggestion);
  const suggested = selected !== null && current === null && selected === settings.suggestion;

  const openPicker = () => {
    setPicked((current) => current ?? {value: selected});
    setPickerOpen(true);
  };

  const save = async () => {
    if (!selected) {
      openPicker();
      return;
    }
    const reportFailure = failure.attempt();
    try {
      await choose(selected);
    } catch (error) {
      reportFailure(error);
    }
  };

  const hint = pickerHint(selected, suggested);
  const saveLabel = () => {
    if (isPending) return <PendingLabel>Saving…</PendingLabel>;
    if (selected) return `Use ${selected}`;
    return 'Save';
  };

  return (
    <section
      aria-labelledby={headingId}
      className={cn('grid gap-3 rounded-lg border bg-card p-4', className)}
      data-testid='reporting-currency-setup'
    >
      <div className='grid gap-0.5'>
        <h2 id={headingId} className='text-card-title text-balance'>
          Which currency should Wisp use for totals?
        </h2>
        <p className='text-body-small text-muted-foreground'>
          {settings.currencyUnavailable && settings.currency
            ? `Wisp can't convert amounts into ${settings.currency}, because the European Central Bank doesn't publish its exchange rates. Choose another main currency; each account and transaction keeps its own.`
            : `Your accounts are in ${codeList(settings.connectedCurrencies)}. Totals and charts add them up in one currency; each account and transaction keeps its own.`}
        </p>
      </div>
      <div className='grid gap-2'>
        <div className='flex flex-wrap items-center gap-2 max-sm:grid'>
          <ResponsiveDialog
            open={pickerOpen}
            onOpenChange={(open) => (open ? openPicker() : setPickerOpen(false))}
          >
            <ResponsiveDialogTrigger asChild>
              <Button
                variant='outline'
                className='justify-between sm:min-w-64'
                aria-describedby={hint ? hintId : undefined}
                disabled={isPending}
                data-testid='reporting-currency-picker'
              >
                <span className='min-w-0 truncate'>
                  {selected ? currencyLabel(selected) : 'Choose a currency'}
                </span>
                <ChevronDown aria-hidden='true' className='text-muted-foreground' />
              </Button>
            </ResponsiveDialogTrigger>
            <ResponsiveDialogContent dismiss='close' className='sm:max-w-lg'>
              <ResponsiveDialogHeader className='px-4 text-start md:px-0'>
                <ResponsiveDialogTitle>Main currency</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  Your accounts&apos; currencies come first.
                </ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
              <div className='flex h-[min(60dvh,--spacing(112))] min-h-0 flex-col px-4 pb-4 md:px-0 md:pb-0'>
                <CurrencyList
                  settings={settings}
                  value={selected}
                  onSelect={(currency) => {
                    setPicked({value: currency});
                    setPickerOpen(false);
                  }}
                />
              </div>
            </ResponsiveDialogContent>
          </ResponsiveDialog>
          <Button
            onClick={() => void save()}
            disabled={isPending}
            data-testid='reporting-currency-save'
          >
            {saveLabel()}
          </Button>
        </div>
        {failure.failed && <FailureAlert>{CURRENCY_SAVE_FAILED}</FailureAlert>}
        {hint && (
          <p id={hintId} className='text-body-small text-muted-foreground'>
            {hint}
          </p>
        )}
      </div>
    </section>
  );
}

export function RecalculatingTotals({currency}: {currency: string | null}) {
  return (
    <StateMessage
      icon={RefreshCw}
      title={currency ? `Recalculating totals in ${currency}` : 'Recalculating totals'}
      description='Converting amounts, which can take a minute. Your accounts and transactions stay as they are.'
    />
  );
}
