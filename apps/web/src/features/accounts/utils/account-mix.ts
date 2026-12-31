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

type Counted = {entry: AccountEntry; cents: number};

function withShares(known: Counted[]) {
  const total = known.reduce((sum, {cents}) => sum + cents, 0);
  const exact = known.map((one) => {
    const share = one.cents / total;
    const tenths = Math.floor(share * WHOLE);
    return {one, share, tenths, remainder: share * WHOLE - tenths};
  });
  const missing = WHOLE - exact.reduce((sum, {tenths}) => sum + tenths, 0);
  const roundedUp = [...exact].sort((a, b) => b.remainder - a.remainder).slice(0, missing);
  return exact.map((part) => ({
    ...part.one,
    tenths: part.tenths + Number(roundedUp.includes(part)),
    share: part.share,
  }));
}

export function accountMix(entries: AccountEntry[]) {
  const total = entries.length > 1 ? centsInTotal(entries) : null;
  if (!total) return null;
  const known = total.balances
    .flatMap(({entry, cents}) => (cents === null ? [] : {entry, cents}))
    .sort((a, b) => b.cents - a.cents);
  if (known.length === 0) return null;
  const hasShares =
    known.length > 1 && known.every(({cents}) => cents >= 0) && known.some(({cents}) => cents > 0);
  return {
    currency: total.currency,
    hasShares,
    counted: hasShares ? withShares(known) : known.map((one) => ({...one, tenths: 0, share: 0})),
    left: total.balances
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
