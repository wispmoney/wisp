import {Link} from '@tanstack/react-router';
import {type ReactNode, useState} from 'react';

import wordmarkDark from '@/assets/brand/wisp-dark.svg';
import wordmarkLight from '@/assets/brand/wisp-light.svg';
import {AppPhoneHeader, Held} from '@/components/shared/layout/phone-frame';
import {ProfileButton} from '@/components/shared/layout/profile-button';
import {OfflineStatus} from '@/components/shared/offline-status';
import {ScrollArea} from '@/components/ui/scroll-area';
import {useIsWide} from '@/hooks/use-is-wide';

import {AppNav} from './app-nav';
import {keepFocusClearOfNav} from './keep-focus-clear';
import {PAGE_LINK} from './nav-look';
import {useNavInPage} from './use-nav-in-page';

function Wordmark() {
  return (
    <Link
      to='/'
      {...PAGE_LINK}
      aria-label='Wisp home'
      className='hit-area shrink-0 rounded-focus focus-inside hit-side max-wide:hidden'
      data-testid='wordmark'
    >
      <img src={wordmarkLight} alt='' className='h-wordmark w-auto dark:hidden' />
      <img src={wordmarkDark} alt='' className='hidden h-wordmark w-auto dark:block' />
    </Link>
  );
}

export function AppShell({children}: {children: ReactNode}) {
  const [pageTop, setPageTop] = useState<HTMLElement | null>(null);
  const isNavInPage = useNavInPage();
  const isNavOverPage = !useIsWide() && !isNavInPage;
  return (
    <div data-app-shell='' className='flex h-dvh flex-col bg-paper'>
      <header className='max-wide:contents wide:flex wide:h-chrome wide:shrink-0 wide:items-center wide:gap-mast-gap wide:border-b wide:border-rule wide:bg-paper wide:px-edge'>
        <Wordmark />
        <Held framed={isNavInPage} slot={pageTop}>
          <AppNav />
        </Held>
        <div className='ml-auto flex items-center gap-mast-gap max-wide:hidden'>
          <OfflineStatus />
          <ProfileButton />
        </div>
      </header>
      <main className='relative flex min-h-0 min-w-0 flex-1 flex-col transition-[margin] duration-change ease-settle motion-reduce:transition-none md:has-data-details-rail:mr-84 xl:has-data-details-rail:mr-108'>
        <AppPhoneHeader />
        <div className='flex shrink-0 px-edge py-1 not-has-[[role=status]]:hidden wide:hidden'>
          <OfflineStatus />
        </div>
        <ScrollArea
          type='auto'
          className='min-h-0 flex-1 [&>[data-radix-scroll-area-viewport]>div]:block! max-wide:[&>[data-radix-scroll-area-viewport]>div]:pb-dock-band'
          viewportProps={{
            'data-page-scroller': '',
            className: 'relative overscroll-contain max-md:overscroll-auto',
            onKeyUp: isNavOverPage ? keepFocusClearOfNav : undefined,
          }}
          scrollbarProps={{className: 'z-30'}}
        >
          <div ref={setPageTop} className='contents' />
          {children}
        </ScrollArea>
        <div aria-hidden className='dock-fade z-15' />
      </main>
    </div>
  );
}
