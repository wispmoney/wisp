import {Link, useLocation} from '@tanstack/react-router';
import {
  CalendarDays,
  ChartNoAxesCombined,
  House,
  type LucideIcon,
  Plus,
  ReceiptText,
  UserRound,
  Wallet,
} from 'lucide-react';
import {useEffect, useRef} from 'react';

import {IconButton} from '@/components/core/icon-button';
import {useAddData} from '@/features/add-data/use-add-data';
import {useSettingsView} from '@/features/settings/utils/settings-address';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {useIsWide} from '@/hooks/use-is-wide';
import {cn} from '@/utils/cn';

import {keepsFocusClear} from './keep-focus-clear';
import {marksTyping} from './marks-typing';
import {NavItemContent} from './nav-item';
import {NAV, NAV_ITEM, PAGE_LINK, PROFILE, PROFILE_MARK} from './nav-look';
import {NavSurface} from './nav-surface';
import {useNavBadges} from './use-nav-badges';
import {useShrinkWhileScrolling} from './use-shrink-while-scrolling';

type NavItem = {
  label: string;
  to: '/' | '/transactions' | '/trends' | '/upcoming' | '/accounts';
  icon: LucideIcon;
  wideOnly?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  {label: 'Home', to: '/', icon: House},
  {label: 'Transactions', to: '/transactions', icon: ReceiptText},
  {label: 'Trends', to: '/trends', icon: ChartNoAxesCombined},
  {label: 'Upcoming', to: '/upcoming', icon: CalendarDays},
  {label: 'Accounts', to: '/accounts', icon: Wallet, wideOnly: true},
];

const SETTINGS = '/settings';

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
  useEffect(keepsFocusClear, []);
  useShrinkWhileScrolling(nav, useLocation({select: (location) => location.pathname}));
  return (
    <nav ref={nav} aria-label='Primary' data-testid='app-nav' className={NAV}>
      <NavSurface />
      {NAV_ITEMS.map((item) => {
        const current = isCurrent(item);
        return (
          <Link
            key={item.to}
            to={item.to}
            {...PAGE_LINK}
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

function initialOf(name: string | undefined) {
  const [first] = name?.trim() ?? '';
  return first ? first.toLocaleUpperCase() : undefined;
}

export function ProfileButton({className}: {className?: string}) {
  const settingsOpen = useSettingsView() !== undefined;
  const initial = initialOf(useCurrentAccount({skipFetch: true}).currentAccount?.name);
  return (
    <Link
      to={SETTINGS}
      aria-label='Settings'
      aria-current={settingsOpen ? 'page' : undefined}
      data-testid='profile-button'
      className={cn(PROFILE, className)}
    >
      {initial ?? <UserRound aria-hidden className='size-soft-glyph icon-stroke' />}
      <span aria-hidden className={PROFILE_MARK} />
    </Link>
  );
}

export function AddDataButton({className}: {className?: string}) {
  const {openMenu} = useAddData();
  return <IconButton label='Add data' icon={<Plus />} onClick={openMenu} className={className} />;
}
