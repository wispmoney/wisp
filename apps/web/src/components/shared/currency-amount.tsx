import {cn} from '@/utils/cn';
import {amountRoundsToZero, signedAmount} from '@/utils/format-currency';

type CurrencyAmountProps = {
  amount: number;
  currency: string;
};

export function CurrencyAmount({amount, currency}: CurrencyAmountProps) {
  const income = amount > 0 && !amountRoundsToZero(amount, currency);
  return (
    <span className={cn('numeric whitespace-nowrap', income && 'text-success')}>
      {signedAmount(amount, currency)}
    </span>
  );
}
