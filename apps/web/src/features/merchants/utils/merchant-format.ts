import type {MerchantGroup, MerchantRankingItem} from '@wisp/contracts';

import {formatMoney, toCents} from '@/features/dashboard/utils/money';

const DAY_MS = 86_400_000;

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

export function formatUsualComparison(
  item: Pick<MerchantRankingItem, 'spending' | 'usual'>,
  currency: string | null,
) {
  if (item.usual === null) return null;
  const usual = toCents(item.usual);
  if (usual <= 0) return 'usually nothing';
  if (usual < 2000) return `usually ${formatMoney(item.usual, currency)}`;
  const difference = toCents(item.spending) - usual;
  if (Math.abs(difference) * 100 < usual * 25) return 'about usual';
  return `${difference > 0 ? '+' : '−'}${Math.round((Math.abs(difference) / usual) * 100)}% vs usual`;
}

/** A payee that only ever paid the owner: its figures are what came in. */
export function receivesOnly(merchant: Pick<MerchantGroup, 'paymentCount' | 'received'>) {
  return merchant.paymentCount === 0 && toCents(merchant.received) > 0;
}

export function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}
