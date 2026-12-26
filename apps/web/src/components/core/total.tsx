import {type FigureText, smallCents} from '@/utils/figure-text';
import {getCurrencyFormatter} from '@/utils/format-currency';

import {Figure} from './figure';
import {WordBone} from './line-bone';

type TotalProps = {
  amount: number | null;
  currency: string;
  longest?: FigureText;
};

const LOOK = 'inline-block pt-display-top text-ink';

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

export function Total({amount, currency, longest}: TotalProps) {
  return (
    <Figure size='total' longest={longest ?? smallCents(amount ?? 0, currency)} className={LOOK}>
      {amount === null ? (
        <span aria-hidden className='invisible'>
          0
        </span>
      ) : (
        <SmallCents amount={amount} currency={currency} />
      )}
    </Figure>
  );
}

export function TotalBone() {
  return (
    <Figure size='total' longest={{text: '0'}} className={LOOK}>
      <WordBone className='w-[3.5em]' />
    </Figure>
  );
}
