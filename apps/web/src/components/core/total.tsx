import {getCurrencyFormatter} from '@/utils/format-currency';

type TotalProps = {
  amount: number | null;
  currency: string;
};

const joined = (parts: Intl.NumberFormatPart[]) => parts.map((part) => part.value).join('');

export function SmallCents({amount, currency}: {amount: number; currency: string}) {
  const parts = getCurrencyFormatter(currency).formatToParts(amount);
  const decimal = parts.findIndex((part) => part.type === 'decimal');
  const centsEnd = parts.findIndex((part) => part.type === 'fraction') + 1;
  if (decimal < 0) return joined(parts);
  return (
    <>
      {joined(parts.slice(0, decimal))}
      <span className='text-cents'>{joined(parts.slice(decimal, centsEnd))}</span>
      {joined(parts.slice(centsEnd))}
    </>
  );
}

export function Total({amount, currency}: TotalProps) {
  return (
    <span className='inline-block pt-display-top font-display text-total text-[length:var(--text-total-fit)] whitespace-nowrap text-ink'>
      {amount === null ? (
        <span aria-hidden className='invisible'>
          0
        </span>
      ) : (
        <SmallCents amount={amount} currency={currency} />
      )}
    </span>
  );
}
