import type {ReportingCurrency} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';

import {FailureAlert} from '@/components/shared/failure-alert';
import {useSettingsForm} from '@/features/settings/components/use-settings-form';
import {useFailureReport} from '@/hooks/use-failure-report';

import {
  CURRENCY_SAVE_FAILED,
  useChooseReportingCurrency,
} from '../api/use-choose-reporting-currency';
import {CurrencyList} from './currency-list';

export function ReportingCurrencyForm({settings}: {settings: ReportingCurrency}) {
  const {close} = useSettingsForm();
  const [saving, setSaving] = useState<string | null>(null);
  // A currency Wisp can't convert into any more is no choice, so nothing is marked current then.
  const current = settings.currencyUnavailable ? null : settings.currency;
  const {choose, isPending} = useChooseReportingCurrency();
  const failure = useFailureReport(CURRENCY_SAVE_FAILED);
  const {trackOpen} = failure;
  useEffect(() => trackOpen(true), [trackOpen]);

  // Land on the current currency, not the search box, so opening shows no ring and no phone keyboard.
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = form.current?.querySelector<HTMLElement>('[aria-current="true"]');
    (row ?? form.current)?.focus({preventScroll: true});
    row?.scrollIntoView({block: 'center'});
  }, []);

  const pick = async (currency: string) => {
    // Choosing the current currency again only confirms one Wisp suggested.
    if (currency === current && settings.confirmed) return close();
    setSaving(currency);
    const reportFailure = failure.attempt();
    try {
      await choose(currency);
      close();
    } catch (error) {
      reportFailure(error);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div ref={form} tabIndex={-1} className='grid gap-3 outline-none'>
      <p className='text-body-small text-muted-foreground'>
        Totals and charts add amounts up in this currency; each account and transaction keeps its
        own. A change recalculates totals, which can take a minute.
      </p>
      {failure.failed && <FailureAlert>{CURRENCY_SAVE_FAILED}</FailureAlert>}
      <CurrencyList
        settings={settings}
        value={current}
        onSelect={(currency) => void pick(currency)}
        disabled={isPending}
        saving={saving}
        scroll={false}
      />
    </div>
  );
}
