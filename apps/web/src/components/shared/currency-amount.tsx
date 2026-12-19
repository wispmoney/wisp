import {cn} from '@/utils/cn';
import {amountRoundsToZero, getCurrencyFormatter} from '@/utils/format-currency';

type CurrencyAmountProps = {
  amount: number;
  currency: string;
};

export function CurrencyAmount({amount, currency}: CurrencyAmountProps) {
  const formatter = getCurrencyFormatter(currency);
  // Intl.NumberFormat: formats a negative amount that rounds to zero with its sign, as "-€0.00".
  const roundsToZero = amountRoundsToZero(amount, currency);
  const formattedAmount = formatter.format(roundsToZero ? 0 : amount);
  const income = !roundsToZero && amount > 0;

  return (
    <span className={cn('numeric whitespace-nowrap', income && 'text-success')}>
      {income && '+'}
      {formattedAmount}
    </span>
  );
}
