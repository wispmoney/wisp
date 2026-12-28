import {Link, useLocation} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import {useIsWide} from '@/hooks/use-is-wide';
import {cn} from '@/utils/cn';

import {marksTyping} from './marks-typing';
import {NavItemContent} from './nav-item';
import {NAV_ITEMS, type NavItem} from './nav-items';
import {NAV, NAV_ITEM} from './nav-look';
import {NavSurface} from './nav-surface';
import {useNavBadges} from './use-nav-badges';
import {useShrinkWhileScrolling} from './use-shrink-while-scrolling';

function useIsCurrent() {
  const pathname = useLocation({select: (location) => location.pathname});
  const wide = useIsWide();
  const within = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  return (item: NavItem) =>
    item.to === '/' ? pathname === '/' || (!wide && within('/accounts')) : within(item.to);
}

export function AppNav() {
  const isCurrent = useIsCurrent();
  const badgeOf = useNavBadges();
  const nav = useRef<HTMLElement>(null);
  useEffect(marksTyping, []);
  useShrinkWhileScrolling(nav, useLocation({select: (location) => location.pathname}));
  return (
    <nav ref={nav} aria-label='Primary' data-testid='app-nav' className={NAV}>
      <NavSurface current={NAV_ITEMS.findIndex(isCurrent)} />
      {NAV_ITEMS.map((item) => {
        const current = isCurrent(item);
        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={current ? 'page' : undefined}
            className={cn(NAV_ITEM, item.wideOnly && 'max-wide:hidden')}
          >
            <NavItemContent
              icon={item.icon}
              label={item.label}
              badge={badgeOf(item.to)}
              current={current}
            />
          </Link>
        );
      })}
    </nav>
  );
}
