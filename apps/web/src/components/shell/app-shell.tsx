import {Link} from '@tanstack/react-router';
import type {ReactNode} from 'react';

import wordmarkDark from '@/assets/brand/wisp-dark.svg';
import wordmarkLight from '@/assets/brand/wisp-light.svg';
import {AppPhoneFooter, AppPhoneHeader} from '@/components/shared/layout/phone-frame';
import {OfflineStatus} from '@/components/shared/offline-status';
import {ScrollArea} from '@/components/ui/scroll-area';
import {PAGE_END_INSET} from '@/utils/page-scroller';

import {AppNav, ProfileButton} from './app-nav';
import {PAGE_LINK} from './nav-look';

function Wordmark() {
  return (
    <Link
      to='/'
      {...PAGE_LINK}
      aria-label='Wisp home'
      className='hit-area shrink-0 rounded-focus max-wide:hidden'
      data-testid='wordmark'
    >
      <img src={wordmarkLight} alt='' className='h-wordmark w-auto dark:hidden' />
      <img src={wordmarkDark} alt='' className='hidden h-wordmark w-auto dark:block' />
    </Link>
  );
}

export function AppShell({children}: {children: ReactNode}) {
  return (
    <div data-app-shell='' className='flex h-dvh flex-col bg-paper'>
      <header
        data-testid='app-top-bar'
        className='max-wide:contents wide:flex wide:h-chrome wide:shrink-0 wide:items-center wide:gap-mast-gap wide:border-b wide:border-rule wide:bg-paper wide:px-edge'
      >
        <Wordmark />
        <AppNav />
        <div className='ml-auto flex items-center gap-mast-gap max-wide:hidden'>
          <OfflineStatus />
          <ProfileButton />
        </div>
      </header>
      <main className='relative flex min-h-0 min-w-0 flex-1 flex-col transition-[margin] duration-change ease-settle motion-reduce:transition-none max-wide:pb-dock-band md:has-data-details-rail:mr-84 xl:has-data-details-rail:mr-108'>
        <AppPhoneHeader />
        <div className='absolute top-2 right-4 z-10 max-md:hidden wide:hidden'>
          <OfflineStatus />
        </div>
        <ScrollArea
          type='auto'
          className='min-h-0 flex-1 [&>[data-radix-scroll-area-viewport]>div]:block!'
          viewportProps={{
            'data-page-scroller': '',
            className: 'relative overscroll-contain max-md:overscroll-auto',
          }}
          scrollbarProps={{
            className: 'z-30',
            style: {
              bottom: `calc(var(--radix-scroll-area-corner-height) + var(${PAGE_END_INSET}, 0px))`,
            },
          }}
        >
          {children}
        </ScrollArea>
        <AppPhoneFooter />
      </main>
    </div>
  );
}
