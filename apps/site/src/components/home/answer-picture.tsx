import {BrandSymbol} from '@/components/core/brand-symbol';
import {PreviewRow} from '@/components/core/preview-row';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';

import {FIGURES_DAY, type homeFigures} from '../../home-figures';
import {centsInEuros, wholeDayInWords} from '../../words';
import {CategoryDot, Piece} from './piece';
import {startsAt} from './starts-at';

type Month = ReturnType<typeof homeFigures>['month'];

export const ASKED = 'Why am I spending more this month?';
export const answerFrom = ({aboveUsual, rises}: Month) =>
  `Mostly ${categoryLabel(rises[0]!.category).toLowerCase()}. You're ${centsInEuros(aboveUsual)} above your usual by ${wholeDayInWords(FIGURES_DAY)}.`;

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
      {month.rises.map(({category, more}, index) => (
        <div
          key={category}
          data-arrives
          style={startsAt(0.65 + index * 0.15)}
          className='border-t border-rule'
        >
          <PreviewRow
            leading={<CategoryDot category={category} />}
            title={categoryLabel(category)}
            detail={null}
            value={`${centsInEuros(more)} more`}
          />
        </div>
      ))}
    </Piece>
    <div
      data-arrives
      style={startsAt(0.95)}
      className='flex items-center gap-2 text-detail text-ink-quiet [--spacing-symbol-link:1.375rem]'
    >
      <BrandSymbol size='link' />
      From your transactions in Wisp
    </div>
  </div>
);
