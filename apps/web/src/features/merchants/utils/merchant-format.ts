import type {MerchantGroup, ScopedMerchantGroupPeriod} from '@wisp/contracts';

import {toCents} from '@/utils/money';
import {formatMonth} from '@/utils/month';

const DAY_MS = 86_400_000;
const FEWEST_FOR_RHYTHM = 3;

export const countedSoFar = (period: Pick<ScopedMerchantGroupPeriod, 'complete' | 'spent'>) =>
  !period.complete && period.spent !== null;

export function formatFrequency(
  merchant: Pick<MerchantGroup, 'paymentCount' | 'firstCountedDate' | 'lastCountedDate'>,
) {
  const {paymentCount, firstCountedDate, lastCountedDate} = merchant;
  if (paymentCount < FEWEST_FOR_RHYTHM || !firstCountedDate || !lastCountedDate) return null;
  const days = (Date.parse(lastCountedDate) - Date.parse(firstCountedDate)) / DAY_MS;
  const gap = days / (paymentCount - 1);
  if (gap <= 1.5) return 'About daily';
  const per = (length: number, unit: string, once: string) => {
    const times = Math.round(length / gap);
    return times <= 1 ? once : `About ${times}× a ${unit}`;
  };
  if (gap < 10) return per(7, 'week', 'About weekly');
  if (gap < 45) return per(30.44, 'month', 'About monthly');
  return per(365.25, 'year', 'About yearly');
}

export function receivesOnly(merchant: Pick<MerchantGroup, 'paymentCount' | 'received'>) {
  return merchant.paymentCount === 0 && toCents(merchant.received) > 0;
}

export function merchantSummary(merchant: MerchantGroup) {
  const {count, paymentCount, excluded} = merchant;
  const counted = count - excluded.missingBaseAmount - excluded.leftOutOrHidden;
  const since = sinceMonth(merchant.firstCountedDate ?? merchant.firstDate);
  const summary = (kind: 'uncounted' | 'income' | 'refund' | 'spending', payments: number) => ({
    kind,
    payments: countLabel(payments, 'payment'),
    since,
    notInTotals: count - counted,
  });
  if (counted === 0) return summary('uncounted', count);
  if (receivesOnly(merchant)) return summary('income', counted);
  if (paymentCount === 0 && toCents(merchant.refunded) > 0) return summary('refund', counted);
  return summary('spending', paymentCount);
}

export function sinceMonth(date: string | null) {
  return date && `since ${formatMonth(date.slice(0, 7), 'MMM yyyy')}`;
}

export function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}
