import type {ReportingCurrency} from '@wisp/contracts';
import {ReactElement, useState} from 'react';

import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';

import {useChooseReportingCurrency} from '../api/use-choose-reporting-currency';
import {CurrencyList} from './currency-list';

/** Changes the reporting currency from a searchable list; choosing one saves it and closes the sheet. */
export function ReportingCurrencyDialog({
  settings,
  trigger,
}: {
  settings: ReportingCurrency;
  /** What opens the dialog: the Settings row. */
  trigger: ReactElement;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  // A currency Wisp can't convert into any more is no choice, so nothing is marked current then.
  const current = settings.currencyUnavailable ? null : settings.currency;
  const {choose, isPending} = useChooseReportingCurrency();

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
      setIsOpen(false);
      return;
    }
    setSaving(currency);
    try {
      await choose(currency);
      setIsOpen(false);
    } catch {
      // The toast reports the failure; keep the list open so the owner can try again.
    } finally {
      setSaving(null);
    }
  };

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={setIsOpen}>
      <ResponsiveDialogTrigger asChild>{trigger}</ResponsiveDialogTrigger>
      <ResponsiveDialogContent
        dismiss='close'
        className='grid-cols-1 sm:max-w-lg'
        onOpenAutoFocus={focusCurrent}
      >
        <ResponsiveDialogHeader className='px-4 text-start md:px-0'>
          <ResponsiveDialogTitle>Reporting currency</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Totals and charts add amounts up in this currency; each account and transaction keeps
            its own. A change recalculates totals, which can take a minute.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className='flex h-[min(60dvh,--spacing(112))] min-h-0 flex-col px-4 pb-4 md:px-0 md:pb-0'>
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
