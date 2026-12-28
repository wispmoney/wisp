import type {RecurringSeries} from '@wisp/contracts';

import {recurringSeries} from './recurring.data';

export const DUE_BILL_TODAY = '2026-10-15';

export const dueBill = (
  index: number,
  name: string,
  date: string,
  overrides: Partial<RecurringSeries> & {amount?: string | null} = {},
) => {
  const {amount = '30.00', ...rest} = overrides;
  const late = date < DUE_BILL_TODAY;
  const due = {paid: [], due: [{date, amount, late}]};
  const none = {paid: [], due: []};
  const isThisMonth = date < '2026-11-01';
  return recurringSeries({
    key: index.toString(16).padStart(32, 'd'),
    name,
    nextExpectedDate: date,
    anchorDay: Number(date.slice(8)),
    typicalAmount: amount ?? '30.00',
    latestAmount: amount ?? '30.00',
    monthlyEquivalent: amount,
    flags: late ? ['LATE'] : [],
    thisMonth: isThisMonth ? due : none,
    nextMonth: isThisMonth ? none : due,
    ...rest,
  });
};
