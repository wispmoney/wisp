import type {RecurringSeries} from '@wisp/contracts';

import {formatPriceChange, riseTone} from '@/features/banking/utils/recurring-format';
import {formatWholeMoney} from '@/utils/money';

export type Hint = {text: string; tone?: 'attention' | 'positive'};

const TONES = {warning: 'attention', success: 'positive'} as const;

export function priceHint(series: RecurringSeries): Hint | null {
  const {priceChange, amountRange, currency} = series;
  const tone = TONES[riseTone(series)];
  if (priceChange)
    return {
      text: formatPriceChange(priceChange, currency),
      ...(Number(priceChange.amount) > 0 && {tone}),
    };
  if (series.status === 'ACTIVE' && series.flags.includes('HIGHER_THAN_USUAL'))
    return {text: 'Higher than usual', tone};
  if (amountRange)
    return {
      text: `${formatWholeMoney(amountRange.low, currency)}–${formatWholeMoney(amountRange.high, currency)}`,
    };
  return null;
}
