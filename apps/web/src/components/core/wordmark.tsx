import {Link, type LinkComponentProps} from '@tanstack/react-router';

import wordmarkDark from '@/assets/brand/wisp-dark.svg';
import wordmarkLight from '@/assets/brand/wisp-light.svg';
import {cn} from '@/utils/cn';

const SIZES = {
  regular: 'h-wordmark',
  compact: 'h-wordmark-compact wide:h-wordmark',
} as const;
type WordmarkSize = {size?: keyof typeof SIZES};

export const WordmarkPicture = ({size = 'regular'}: WordmarkSize) => (
  <>
    <img src={wordmarkLight} alt='' className={cn('w-auto dark:hidden', SIZES[size])} />
    <img src={wordmarkDark} alt='' className={cn('hidden w-auto dark:block', SIZES[size])} />
  </>
);

export function Wordmark({
  size,
  ...props
}: Omit<LinkComponentProps<'a'>, 'className' | 'children'> & WordmarkSize) {
  return (
    <Link
      to='/'
      aria-label='Wisp home'
      className='hit-area flex w-fit shrink-0 press rounded-focus transition-[scale] duration-press focus-inside hit-side'
      data-testid='wordmark'
      {...props}
    >
      <WordmarkPicture size={size} />
    </Link>
  );
}
