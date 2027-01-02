import {BrandSymbol} from '@/components/core/brand-symbol';
import {PreviewRow} from '@/components/core/preview-row';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';

import {FIGURES_DAY, type homeFigures} from '../../home-figures';
import {centsInEuros, wholeDayInWords} from '../../words';
import {CategoryAlone, Piece, ShopMark} from './piece';
import {startsAt} from './starts-at';

type Month = ReturnType<typeof homeFigures>['month'];

export const ASKED = 'Why am I spending more this month?';
export const answerFrom = ({aboveUsual, largestRise}: Month) =>
  `Mostly ${categoryLabel(largestRise.category).toLowerCase()}. You're ${centsInEuros(aboveUsual)} above your usual by ${wholeDayInWords(FIGURES_DAY)}.`;

export const causesOf = ({largestRise, dearer}: Month) => [
  {
    name: categoryLabel(largestRise.category),
    more: `${centsInEuros(largestRise.more)} more`,
    mark: <CategoryAlone category={largestRise.category} />,
  },
  {
    name: dearer.name,
    more: `${centsInEuros(dearer.more)} more`,
    mark: <ShopMark {...dearer} />,
  },
];

export const AnswerPicture = ({month}: {month: Month}) => (
  <div className='mx-auto grid w-full max-w-site-chat gap-3.5'>
    <div
      data-arrives
      className='max-w-[85%] justify-self-end rounded-site-bubble rounded-br-site-sheet bg-ink px-4 py-2.75 text-copy text-paper'
    >
      {ASKED}
    </div>
    <Piece
      at={0.35}
      className='rounded-site-bubble rounded-bl-site-sheet px-site-piece-side pt-4 pb-2'
    >
      <p className='mb-3.5 text-copy text-pretty text-ink'>{answerFrom(month)}</p>
      {causesOf(month).map(({name, more, mark}, index) => (
        <div
          key={name}
          data-arrives
          style={startsAt(0.65 + index * 0.15)}
          className='border-t border-rule'
        >
          <PreviewRow leading={mark} title={name} detail={null} value={more} />
        </div>
      ))}
    </Piece>
    <div
      data-arrives
      style={startsAt(0.95)}
      className='flex items-center gap-2 text-detail text-ink-quiet'
    >
      <BrandSymbol size='note' />
      From your transactions in Wisp
    </div>
  </div>
);
