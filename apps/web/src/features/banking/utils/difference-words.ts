import {unlessHidden} from '@/utils/hidden-amounts';
import {centsMoney} from '@/utils/money';

export function differenceWords(
  {through, compared}: {through: number; compared: number},
  currency: string,
  {isSmall = false}: {isSmall?: boolean} = {},
) {
  const exact = through - compared;
  const difference = isSmall ? 0 : exact;
  const more = difference > 0;
  const amount = () =>
    unlessHidden(
      `${centsMoney(Math.abs(difference), currency)} ${more ? 'more' : 'less'}`,
      more ? 'More' : 'Less',
    );
  const same = exact === 0 ? 'Same' : 'About the same';
  return {
    difference,
    words: difference === 0 ? same : amount(),
    joint: difference === 0 ? 'as' : 'than',
  };
}
