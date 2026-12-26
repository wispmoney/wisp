import {Link, useLocation} from '@tanstack/react-router';
import {
  CalendarDays,
  ChartNoAxesCombined,
  House,
  type LucideIcon,
  ReceiptText,
  Wallet,
} from 'lucide-react';
import {useEffect, useRef} from 'react';

import {useIsWide} from '@/hooks/use-is-wide';
import {useSettingsView} from '@/hooks/use-settings-view';
import {cn} from '@/utils/cn';

import {marksTyping} from './marks-typing';
import {NavItemContent} from './nav-item';
import {NAV, NAV_COUNTED, NAV_ITEM, PAGE_LINK} from './nav-look';
import {NavSurface} from './nav-surface';
import {useNavBadges} from './use-nav-badges';
import {useShrinkWhileScrolling} from './use-shrink-while-scrolling';

type NavItem = {
  label: string;
  to: '/' | '/transactions' | '/trends' | '/upcoming' | '/accounts';
  icon: LucideIcon;
  wideOnly?: boolean;
  counts?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  {label: 'Home', to: '/', icon: House},
  {label: 'Transactions', to: '/transactions', icon: ReceiptText, counts: true},
  {label: 'Trends', to: '/trends', icon: ChartNoAxesCombined},
  {label: 'Upcoming', to: '/upcoming', icon: CalendarDays},
  {label: 'Accounts', to: '/accounts', icon: Wallet, wideOnly: true},
];

function useIsCurrent() {
  const pathname = useLocation({select: (location) => location.pathname});
  const settingsOpen = useSettingsView() !== undefined;
  const wide = useIsWide();
  const within = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  return (item: NavItem) =>
    !settingsOpen &&
    (item.to === '/' ? pathname === '/' || (!wide && within('/accounts')) : within(item.to));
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
            {...PAGE_LINK}
            aria-current={current ? 'page' : undefined}
            className={cn(NAV_ITEM, item.wideOnly && 'max-wide:hidden', item.counts && NAV_COUNTED)}
          >
            <NavItemContent
              icon={item.icon}
              label={item.label}
              badge={badgeOf(item.to)}
              counts={item.counts}
              current={current}
            />
          </Link>
        );
      })}
    </nav>
  );
}
