import type {ReportingCurrency} from '@wisp/contracts';
import {ReactElement, useState} from 'react';

import {FailureAlert} from '@/components/shared/failure-alert';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {useFailureReport} from '@/hooks/use-failure-report';

import {
  CURRENCY_SAVE_FAILED,
  useChooseReportingCurrency,
} from '../api/use-choose-reporting-currency';
import {CurrencyList} from './currency-list';

export function ReportingCurrencyDialog({
  settings,
  trigger,
}: {
  settings: ReportingCurrency;
  trigger: ReactElement;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  // A currency Wisp can't convert into any more is no choice, so nothing is marked current then.
  const current = settings.currencyUnavailable ? null : settings.currency;
  const {choose, isPending} = useChooseReportingCurrency();
  const failure = useFailureReport(CURRENCY_SAVE_FAILED);

  const changeOpen = (open: boolean) => {
    failure.trackOpen(open);
    setIsOpen(open);
  };

  // Land on the current currency, not the search box, so opening shows no ring and no phone keyboard.
  const focusCurrent = (event: Event) => {
    event.preventDefault();
    const content = event.currentTarget as HTMLElement;
    const row = content.querySelector<HTMLElement>('[aria-current="true"]');
    (row ?? content).focus({preventScroll: true});
    row?.scrollIntoView({block: 'center'});
  };

  const pick = async (currency: string) => {
    // Choosing the current currency again only confirms one Wisp suggested.
    if (currency === current && settings.confirmed) {
      changeOpen(false);
      return;
    }
    setSaving(currency);
    const reportFailure = failure.attempt();
    try {
      await choose(currency);
      changeOpen(false);
    } catch (error) {
      reportFailure(error);
    } finally {
      setSaving(null);
    }
  };

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={changeOpen}>
      <ResponsiveDialogTrigger asChild>{trigger}</ResponsiveDialogTrigger>
      <ResponsiveDialogContent
        dismiss='close'
        className='sm:max-w-lg'
        onOpenAutoFocus={focusCurrent}
      >
        <ResponsiveDialogHeader className='px-4 text-start md:px-0'>
          <ResponsiveDialogTitle>Main currency</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Totals and charts add amounts up in this currency; each account and transaction keeps
            its own. A change recalculates totals, which can take a minute.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className='flex h-[min(60dvh,--spacing(112))] min-h-0 flex-col px-4 pb-4 md:px-0 md:pb-0'>
          {failure.failed && <FailureAlert className='mb-2'>{CURRENCY_SAVE_FAILED}</FailureAlert>}
          <CurrencyList
            settings={settings}
            value={current}
            onSelect={(currency) => void pick(currency)}
            disabled={isPending}
            saving={saving}
          />
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
