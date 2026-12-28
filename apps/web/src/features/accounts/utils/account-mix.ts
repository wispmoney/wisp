import {
  type AccountEntry,
  accountBalance,
  centsInTotal,
} from '@/features/banking/utils/account-groups';
import {lacksRateFor} from '@/features/banking/utils/missing-rates';
import {getFormatter} from '@/utils/money';

const WHOLE = 1000;
const TONES = [
  'var(--color-share-1)',
  'var(--color-share-2)',
  'var(--color-share-3)',
  'var(--color-share-4)',
  'var(--color-share-5)',
  'var(--color-share-6)',
] as const;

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
  const hasShares = known.every(({cents}) => cents >= 0) && known.some(({cents}) => cents > 0);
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
  const percent = getFormatter('share', {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return share > 0 && share < 1 / WHOLE
    ? `<${percent.format(1 / WHOLE)}`
    : percent.format(tenths / WHOLE);
}

export function mixTones(count: number) {
  const last = TONES.length - 1;
  const gaps = Math.min(count, TONES.length) - 1;
  return Array.from(
    {length: count},
    (_, index) => TONES[gaps > 0 ? Math.min(last, Math.round((index * last) / gaps)) : 0],
  );
}

export function mixParts({counted}: Pick<AccountMix, 'counted'>) {
  const tones = mixTones(counted.length);
  const own = counted.length > TONES.length ? TONES.length - 1 : counted.length;
  const parts = counted.slice(0, own).map(({entry, cents}, index) => ({
    key: entry.account.id,
    size: cents,
    tone: tones[index],
  }));
  if (own === counted.length) return parts;
  const rest = counted.slice(own).reduce((sum, {cents}) => sum + cents, 0);
  return [...parts, {key: 'rest', size: rest, tone: tones[own]}];
}
