import {expect, test} from 'vitest';

import {holdsStatedBalance} from '@/features/file-import/utils/stated-balance';

const TODAY = '2026-11-05';
const stated = {
  balanceSource: 'stated' as const,
  balanceSourceDate: TODAY,
  balanceUpdatedAt: `${TODAY}T00:00:00.000Z`,
  currentBalanceAmount: '87.50000000',
};

test.each([
  ['stated today', {}, true],
  ['of another amount', {currentBalanceAmount: '100.00000000'}, false],
  ['changed by a later booking', {balanceUpdatedAt: '2026-11-07T00:00:00.000Z'}, false],
  [
    'stated on an earlier day',
    {balanceSourceDate: '2026-11-04', balanceUpdatedAt: '2026-11-04T00:00:00.000Z'},
    false,
  ],
  ['from a statement of today', {balanceSource: 'file' as const}, false],
  ['that is missing', {balanceSource: null, balanceSourceDate: null}, false],
])('a balance %s holds the amount entered today: %s', (_, change, holds) => {
  expect(holdsStatedBalance({...stated, ...change}, {amount: '87.5', enteredOn: TODAY})).toBe(
    holds,
  );
});
