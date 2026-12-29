import {Link, type LinkComponentProps} from '@tanstack/react-router';

import wordmarkDark from '@/assets/brand/wisp-dark.svg';
import wordmarkLight from '@/assets/brand/wisp-light.svg';

export const WordmarkPicture = () => (
  <>
    <img src={wordmarkLight} alt='' className='h-wordmark w-auto dark:hidden' />
    <img src={wordmarkDark} alt='' className='hidden h-wordmark w-auto dark:block' />
  </>
);

export function Wordmark(props: Omit<LinkComponentProps<'a'>, 'className' | 'children'>) {
  return (
    <Link
      to='/'
      aria-label='Wisp home'
      className='hit-area shrink-0 press rounded-focus transition-[scale] duration-press focus-inside hit-side'
      data-testid='wordmark'
      {...props}
    >
      <WordmarkPicture />
    </Link>
  );
}
