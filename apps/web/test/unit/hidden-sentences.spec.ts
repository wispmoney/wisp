import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {itemAmount} from '../../src/features/banking/utils/recurring-month';
import {standsOutWords} from '../../src/features/home/utils/stands-out';
import {paidSinceSentence} from '../../src/features/upcoming/utils/cancelling';
import {changeRow} from '../../src/features/upcoming/utils/change-row';
import {chartSummary} from '../../src/features/upcoming/utils/payment-points';
import {priceHint} from '../../src/features/upcoming/utils/price-hint';
import {spokenPayments} from '../../src/features/upcoming/utils/words';
import {recurringSeries} from '../data/recurring.data';
import {hideAmounts} from './amounts-switch';

const NOW = new Date('2026-12-17T12:00:00').getTime();

beforeEach(() => void vi.useFakeTimers({now: NOW, toFake: ['Date']}));
afterEach(() => {
  vi.useRealTimers();
  hideAmounts(false);
});

const TODAY = '2026-12-17';
const priceChange = {amount: '2.00', since: '2026-11-03'};
const gym = recurringSeries({key: 'gym', name: 'Example Gym', priceChange, currency: 'EUR'});

test('a sentence about an amount says the rest while amounts are hidden', () => {
  const said = () => {
    const [above, unspentBefore] = (
      [
        {category: 'GROCERIES', spending: '240.00', usual: '200.00', isNew: false},
        {category: 'EDUCATION', spending: '78.40', usual: '0.00', isNew: true},
      ] as const
    ).map((one) => standsOutWords({kind: 'CATEGORY_ABOVE', through: TODAY, ...one}, 'EUR', NOW));
    return [
      above.title,
      above.detail,
      unspentBefore.title,
      unspentBefore.detail,
      priceHint(gym)?.text,
      priceHint({...gym, priceChange: null, amountRange: {low: '10', high: '14'}})?.text,
      changeRow({kind: 'PRICE_CHANGE', series: gym, amount: '12.00', priceChange}, TODAY).detail[0]
        .text,
      paidSinceSentence(
        {
          ...gym,
          cancellation: {
            on: '2026-10-28',
            answered: [],
            paidSince: [
              {id: 'a', date: '2026-11-03', amount: '12.00'},
              {id: 'b', date: '2026-12-03', amount: '12.00'},
            ],
          },
        },
        TODAY,
      ),
      chartSummary({...gym, typicalAmount: '12.00'}, [
        {id: 'a', date: '2026-11-03', tick: 'Nov', cents: 1000},
        {id: 'b', date: '2026-12-03', tick: 'Dec', cents: 1400},
      ]),
      spokenPayments(
        [{id: 'a', series: gym, date: '2026-12-20', kind: 'coming', cents: 1200}],
        'EUR',
      ),
    ];
  };
  expect(said()).toEqual([
    'Groceries is €40 above usual',
    '€240 so far\u00a0· usually €200 by 17\u00a0Dec',
    'Education is new this month: €78',
    'So far, to 17\u00a0Dec',
    '+€2.00 since Nov',
    '€10–€14',
    'Was €10.00\u00a0· since 3 Nov',
    'You cancelled this on 28 Oct. Since then you paid €12.00 on 3 Nov and €12.00 on 3 Dec.',
    '2 payments from 3 Nov to 3 Dec, between €10.00 and €14.00. The dashed line marks the usual amount, €12.',
    '1 bill, €12.00',
  ]);
  hideAmounts(true);
  expect(said()).toEqual([
    'Groceries is above usual',
    'So far, to 17\u00a0Dec',
    'Education is new this month',
    'So far, to 17\u00a0Dec',
    'Went up in Nov',
    'Amount varies',
    'Since 3 Nov',
    'You cancelled this on 28 Oct. Since then you paid on 3 Nov and 3 Dec.',
    '2 payments from 3 Nov to 3 Dec. The dashed line marks the usual amount.',
    '1 bill, amount hidden',
  ]);
});

test('an estimate loses its about and income keeps its plus while amounts are hidden', () => {
  const variable = {...gym, amountKind: 'VARIABLE', direction: 'INCOME'} as const;
  const amount = () =>
    itemAmount({id: 'a', series: variable, date: '2026-12-20', kind: 'coming', cents: 1200}, 'EUR');
  expect(amount()).toBe('about +€12');
  hideAmounts(true);
  expect(amount()).toBe('+€••••');
});
