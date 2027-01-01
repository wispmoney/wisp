import {
  categoryColour,
  categoryLabel,
  categoryMark,
} from '@/features/banking/utils/bank-transaction-category-meta';

import type {homeFigures} from '../../home-figures';
import {centsInEuros} from '../../words';
import {RowPiece, ShopMark} from './piece';
import {startsAt} from './starts-at';

type Sorted = ReturnType<typeof homeFigures>['sorted'];

export const BANK_LINES: Record<string, string> = {
  Lidl: 'CARD 4471 LIDL 1043 18:52',
  Netflix: 'NETFLIX.COM 866-579-7172 NL',
  Uber: 'UBR* PENDING.UBER.COM',
  IKEA: 'IKEA 391 KASSA 07 TRX 88120',
  'Booking.com': 'BKG*HOTEL AT BOOKING.C',
};

const COLUMNS = 'wide:grid wide:grid-cols-[minmax(0,5fr)_3.5rem_minmax(0,6fr)] wide:gap-x-4';

function CategoryName({category}: Pick<Sorted[number], 'category'>) {
  const {icon: Icon} = categoryMark(category);
  return (
    <span
      className='flex items-center gap-1.5 [&_svg]:size-cell-glyph [&_svg]:icon-stroke'
      style={{color: categoryColour(category)}}
    >
      <Icon />
      {categoryLabel(category)}
    </span>
  );
}

export const SortingPicture = ({sorted}: {sorted: Sorted}) => (
  <div>
    <div className={`hidden pb-3.5 text-detail text-ink-quiet ${COLUMNS}`}>
      <span>What your bank shows</span>
      <span className='col-start-3'>What Wisp shows</span>
    </div>
    <div className='space-y-5 wide:space-y-2.5'>
      {sorted.map(({name, category, cents}, index) => (
        <div key={name} className={`items-center ${COLUMNS}`}>
          <span className='mb-1.75 block px-1 text-detail text-ink-soft tabular-nums wide:mb-0 wide:px-0 wide:text-preview'>
            {BANK_LINES[name]}
          </span>
          <span className='relative block overflow-hidden py-1 max-wide:hidden'>
            <span className='block site-wire' />
            <span
              data-passes
              style={startsAt(0.05 + index * 0.15)}
              className='absolute inset-y-0 left-0 w-full'
            >
              <span className='mx-auto block size-2 rounded-full bg-action' />
            </span>
          </span>
          <RowPiece
            at={0.3 + index * 0.15}
            leading={<ShopMark name={name} category={category} />}
            title={name}
            detail={<CategoryName category={category} />}
            value={centsInEuros(cents)}
          />
        </div>
      ))}
    </div>
  </div>
);
