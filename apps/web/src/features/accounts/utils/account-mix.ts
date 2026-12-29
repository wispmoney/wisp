import {
  type AccountEntry,
  accountBalance,
  centsInTotal,
} from '@/features/banking/utils/account-groups';
import {lacksRateFor} from '@/features/banking/utils/missing-rates';

const WHOLE = 1000;
const percent = new Intl.NumberFormat(undefined, {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function tenthsOf(cents: number[]) {
  const total = cents.reduce((sum, one) => sum + one, 0);
  const exact = cents.map((one) => (one / total) * WHOLE);
  const tenths = exact.map(Math.floor);
  const missing = WHOLE - tenths.reduce((sum, one) => sum + one, 0);
  const byRemainder = exact
    .map((one, index) => ({index, remainder: one - tenths[index]}))
    .sort((a, b) => b.remainder - a.remainder);
  for (const {index} of byRemainder.slice(0, missing)) tenths[index] += 1;
  return tenths;
}

export function accountMix(entries: AccountEntry[]) {
  const total = entries.length > 1 ? centsInTotal(entries) : null;
  if (!total) return null;
  const read = entries.map((entry, index) => ({entry, cents: total.cents[index]}));
  const known = read
    .flatMap(({entry, cents}) => (cents === null ? [] : {entry, cents}))
    .sort((a, b) => b.cents - a.cents);
  if (known.length === 0) return null;
  const hasShares =
    known.length > 1 && known.every(({cents}) => cents >= 0) && known.some(({cents}) => cents > 0);
  const sum = known.reduce((all, {cents}) => all + cents, 0);
  const tenths = hasShares ? tenthsOf(known.map(({cents}) => cents)) : [];
  return {
    currency: total.currency,
    hasShares,
    counted: known.map((one, index) => ({
      ...one,
      tenths: tenths[index] ?? 0,
      share: hasShares ? one.cents / sum : 0,
    })),
    left: read
      .filter(({cents}) => cents === null)
      .map(({entry}) => ({
        entry,
        reason: accountBalance(entry.account)
          ? `Not counted, ${lacksRateFor([entry.account.currency])}`
          : 'No balance known',
      })),
  };
}

export type AccountMix = NonNullable<ReturnType<typeof accountMix>>;

export function shareText(tenths: number, share: number) {
  return share > 0 && share < 1 / WHOLE
    ? `<${percent.format(1 / WHOLE)}`
    : percent.format(tenths / WHOLE);
}
