import {getCurrencyFormatter} from '@/utils/format-currency';

type TotalProps = {
  /** `null` when the figure isn't known: it shows blank, never zero. */
  amount: number | null;
  currency: string;
};

const joined = (parts: Intl.NumberFormatPart[]) => parts.map((part) => part.value).join('');

export function Total({amount, currency}: TotalProps) {
  const parts = amount === null ? [] : getCurrencyFormatter(currency).formatToParts(amount);
  const decimal = parts.findIndex((part) => part.type === 'decimal');
  const centsEnd = parts.findIndex((part) => part.type === 'fraction') + 1;
  return (
    <span className='inline-block pt-display-top font-display text-total whitespace-nowrap text-ink'>
      {amount === null && (
        <span aria-hidden className='invisible'>
          0
        </span>
      )}
      {decimal < 0 ? (
        joined(parts)
      ) : (
        <>
          {joined(parts.slice(0, decimal))}
          <span className='text-cents'>{joined(parts.slice(decimal, centsEnd))}</span>
          {joined(parts.slice(centsEnd))}
        </>
      )}
    </span>
  );
}
