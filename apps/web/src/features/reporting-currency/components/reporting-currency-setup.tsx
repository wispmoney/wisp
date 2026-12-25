import type {ReportingCurrency} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {SelectField} from '@/components/core/select-field';
import {useRetry} from '@/components/core/use-retry';
import {BandMessage} from '@/components/shared/band-message';
import {usePageQuestion} from '@/components/shared/page-status';
import {WaitingMessage} from '@/components/shared/waiting-message';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureReport} from '@/hooks/use-failure-report';

import {
  CURRENCY_SAVE_FAILED,
  useChooseReportingCurrency,
} from '../api/use-choose-reporting-currency';
import {useReportingCurrency} from '../api/use-reporting-currency';
import {currencyOptions} from '../utils/currency-options';

const codeList = (codes: string[]) =>
  codes.length < 2
    ? codes.join('')
    : `${codes.slice(0, -1).join(', ')} and ${codes[codes.length - 1]}`;

const QUESTION = 'Which currency should totals use?';
const OFFLINE = 'Offline\u00a0· Connect to save';
const NOT_CHOSEN = 'Choose a currency before saving.';
const SUGGESTED = 'Suggested from your recent transactions.';

const SEARCH = {
  label: 'Search by code or name',
  noMatch: 'No matching currency. Clear the search to see them all.',
};

export function ReportingCurrencySetup() {
  const {data: settings} = useReportingCurrency();
  if (!settings?.setupRequired) return null;
  return <Setup settings={settings} />;
}

function pickerHint(selected: string | null, suggested: boolean) {
  if (selected === null) return NOT_CHOSEN;
  return suggested ? SUGGESTED : null;
}

function Setup({settings}: {settings: ReportingCurrency}) {
  const [picked, setPicked] = useState<{value: string | null} | null>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const {choose, isPending} = useChooseReportingCurrency({failsInPlace: true});
  const {trackOpen, attempt, giveWay, failed, inPlace} = useFailureReport(CURRENCY_SAVE_FAILED);
  useEffect(() => trackOpen(true), [trackOpen]);
  const offline = !useIsOnline() && !isPending;
  const current = settings.currencyUnavailable ? null : settings.currency;
  const selected = picked ? picked.value : (current ?? settings.suggestion);
  const suggested = selected !== null && current === null && selected === settings.suggestion;

  const placeAfterSaving = usePageQuestion(QUESTION);
  const {retry: save} = useRetry(
    saveButton,
    async () => {
      const reportFailure = attempt();
      try {
        await choose(selected!);
      } catch (error) {
        reportFailure(error);
      }
    },
    placeAfterSaving && (() => placeAfterSaving),
  );

  return (
    <BandMessage
      title={QUESTION}
      after={
        <div className='mt-4 wide:max-w-[62ch]'>
          <SelectField
            ref={picker}
            label='Main currency'
            placeholder='Choose a currency'
            value={selected}
            options={currencyOptions(settings)}
            search={SEARCH}
            disabled={isPending}
            onOpenChange={(open) => {
              if (open) setPicked((before) => before ?? {value: selected});
            }}
            onValueChange={(currency) => {
              giveWay();
              setPicked({value: currency});
            }}
            hint={<span role='status'>{offline ? OFFLINE : pickerHint(selected, suggested)}</span>}
            failure={{
              text: offline ? undefined : inPlace.text,
              room: [...inPlace.room, OFFLINE, NOT_CHOSEN, SUGGESTED],
            }}
            action={
              <Button
                ref={saveButton}
                width='content-when-wide'
                busy={isPending}
                busyLabel='Saving…'
                failed={failed && !offline}
                disabled={offline}
                onClick={() => (selected ? save() : picker.current!.click())}
              >
                {selected ? `Use ${selected}` : 'Save'}
              </Button>
            }
          />
        </div>
      }
    >
      {settings.currencyUnavailable && settings.currency
        ? `Can't convert amounts into ${settings.currency}, because there are no current exchange rates for it. Choose another main currency. Each account and transaction keeps its own.`
        : `Your accounts are in ${codeList(settings.connectedCurrencies)}. Totals and charts add them up in one currency. Each account and transaction keeps its own.`}
    </BandMessage>
  );
}

export function RecalculatingTotals({currency}: {currency: string | null}) {
  return (
    <WaitingMessage
      title={currency ? `Recalculating totals in ${currency}` : 'Recalculating totals'}
    >
      Converting amounts, which can take a minute.
    </WaitingMessage>
  );
}
