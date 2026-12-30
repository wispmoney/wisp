import type {RecurringSeries, RecurringSeriesList, RecurringSeriesLists} from '@wisp/contracts';
import {ShoppingBasket} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {Fold, KeepsFolds} from '@/components/core/fold';
import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';
import {AllRecurring} from '@/features/upcoming/components/all-recurring';
import type {RecurringView} from '@/features/upcoming/types/recurring-search';

import {Chapter, Specimen, Specimens} from './parts';

const TODAY = '2026-10-15';
const NOTHING_DUE = {paid: [], due: []};

const bill = (name: string, overrides: Partial<RecurringSeries> = {}): RecurringSeries => ({
  key: name,
  name,
  direction: 'EXPENSE',
  cadence: 'MONTHLY',
  amountKind: 'FIXED',
  currency: 'EUR',
  typicalAmount: '30.00',
  latestAmount: '30.00',
  monthlyEquivalent: '30.00',
  yearlyEquivalent: '360.00',
  transactionCount: 6,
  firstDate: '2026-04-20',
  lastDate: '2026-09-20',
  nextExpectedDate: '2026-10-20',
  anchorDay: 20,
  status: 'ACTIVE',
  flags: [],
  priceChange: null,
  priceHistory: null,
  hidden: false,
  cancellation: null,
  continuation: null,
  amountRange: null,
  recentPayments: [],
  category: 'SERVICES',
  bankAccountId: '00000000-0000-4000-8000-000000000001',
  merchantLogoUrl: null,
  thisMonth: NOTHING_DUE,
  nextMonth: NOTHING_DUE,
  dueAfterNextMonth: [],
  ...overrides,
});

function listOf(series: RecurringSeries[]): RecurringSeriesList {
  const active = series.filter(({status}) => status === 'ACTIVE');
  const total = active.reduce((sum, {monthlyEquivalent}) => sum + Number(monthlyEquivalent), 0);
  return {
    series,
    monthlyTotal: total.toFixed(2),
    yearlyTotal: (total * 12).toFixed(2),
    unconvertedCount: active.filter(({monthlyEquivalent}) => monthlyEquivalent === null).length,
    thisMonth: {month: '2026-10', paid: '0.00', remaining: '0.00'},
    nextMonth: {month: '2026-11', remaining: '0.00'},
    baseCurrency: 'EUR',
  };
}

const LISTS: RecurringSeriesLists = {
  expenses: listOf([
    bill('Example Internet'),
    bill('Example Hosting', {
      currency: 'USD',
      typicalAmount: '19.00',
      latestAmount: '19.00',
      monthlyEquivalent: null,
      yearlyEquivalent: null,
    }),
    bill('Example Club', {
      category: null,
      typicalAmount: '12.50',
      monthlyEquivalent: '12.50',
      yearlyEquivalent: '150.00',
    }),
    bill('Example Magazine', {
      status: 'ENDED',
      lastDate: '2026-10-10',
      cancellation: {
        on: '2026-08-28',
        paidSince: [
          {id: '00000000-0000-4000-8000-000000000002', date: '2026-10-10', amount: '30.00'},
        ],
        answered: [],
      },
      thisMonth: null,
      nextMonth: null,
    }),
  ]),
  income: listOf([]),
};

function AllRecurringSpecimen({starts}: {starts: RecurringView}) {
  const [view, setView] = useState(starts);
  const [open, setOpen] = useState<readonly string[]>(['ended']);
  return (
    <KeepsFolds open={open} onChange={setOpen}>
      <AllRecurring
        view={view}
        month={undefined}
        lists={LISTS}
        failure={undefined}
        today={TODAY}
        onShow={(next) => setView(next.view ?? view)}
        rows={{openKey: null, onOpen: () => undefined}}
      />
    </KeepsFolds>
  );
}

const Narrow = ({children}: {children: ReactNode}) => (
  <div className='@container/rows w-60 max-w-full'>{children}</div>
);

export function RecurringParts() {
  const [open, setOpen] = useState<readonly string[]>(['ended']);
  return (
    <Chapter id='recurring' title='All recurring'>
      <Specimens>
        <Specimen state='Charged again after cancelling, a bill not converted yet, and one without a category'>
          <AllRecurringSpecimen starts='all' />
        </Specimen>
        <Specimen state='Nothing hidden'>
          <AllRecurringSpecimen starts='hidden' />
        </Specimen>
        <Specimen state='A detail with no room beside the amount takes a line of its own'>
          <Narrow>
            <Row
              data-sample='row-detail-wraps'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              wrappingDetail={[
                {text: 'Was €1,234.99 · since 23 September 2026'},
                {text: 'Was €1,234.99 · since 23 Sep'},
              ]}
              value='€1,244.99'
              secondValue='€10.00 more'
            />
          </Narrow>
        </Specimen>
        <Specimen state='A fold whose list keeps it open'>
          <div data-sample='fold-kept'>
            <KeepsFolds open={open} onChange={setOpen}>
              <Fold name='ended' title='1 ended'>
                <p className='font-text text-copy text-ink-soft'>Example Magazine</p>
              </Fold>
            </KeepsFolds>
          </div>
        </Specimen>
      </Specimens>
    </Chapter>
  );
}
