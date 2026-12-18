import {getCurrencyFormatter} from '@/utils/format-currency';

type TotalProps = {
  /** `null` when the figure isn't known: it shows blank, never zero. */
  amount: number | null;
  currency: string;
};

/** A large total: whole units at full size, the decimal part smaller on the same baseline. */
export function Total({amount, currency}: TotalProps) {
  if (amount === null) return <span className='font-display text-total text-ink-quiet'>–</span>;
  const parts = getCurrencyFormatter(currency).formatToParts(amount);
  const decimal = parts.findIndex((part) => part.type === 'decimal');
  const whole = (decimal < 0 ? parts : parts.slice(0, decimal)).map((part) => part.value).join('');
  const fraction =
    decimal < 0
      ? ''
      : parts
          .slice(decimal)
          .map((part) => part.value)
          .join('');
  return (
    <span className='inline-block pt-display-top font-display text-total whitespace-nowrap text-ink'>
      {whole}
      {fraction && <span className='text-cents'>{fraction}</span>}
    </span>
  );
}
