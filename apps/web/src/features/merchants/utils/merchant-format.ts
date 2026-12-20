import type {MerchantGroup, ScopedMerchantGroupPeriod} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';

const DAY_MS = 86_400_000;

export const countedSoFar = (period: Pick<ScopedMerchantGroupPeriod, 'complete' | 'spent'>) =>
  !period.complete && period.spent !== null;

export function formatFrequency(
  merchant: Pick<MerchantGroup, 'paymentCount' | 'firstPaymentDate' | 'lastPaymentDate'>,
) {
  const {paymentCount, firstPaymentDate, lastPaymentDate} = merchant;
  if (paymentCount < 2 || !firstPaymentDate || !lastPaymentDate) return null;
  const days = (Date.parse(lastPaymentDate) - Date.parse(firstPaymentDate)) / DAY_MS;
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

export function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}
