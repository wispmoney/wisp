import markDark from '@/assets/brand/mark-dark.svg';
import markLight from '@/assets/brand/mark-light.svg';
import {cn} from '@/utils/cn';

const SIZES = {
  note: 'size-symbol-note',
  link: 'size-symbol-link',
  way: 'size-symbol-way',
  message: 'size-symbol',
} as const;

export function BrandSymbol({size}: {size: keyof typeof SIZES}) {
  return (
    <>
      <img src={markLight} alt='' className={cn(SIZES[size], 'max-w-none shrink-0 dark:hidden')} />
      <img
        src={markDark}
        alt=''
        className={cn(SIZES[size], 'hidden max-w-none shrink-0 dark:block')}
      />
    </>
  );
}
