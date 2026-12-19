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

import {IconButton} from '@/components/core/icon-button';
import {ICON_BUTTON} from '@/components/core/icon-button-look';
import {useAddData} from '@/features/add-data/use-add-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {
  getAutomaticSyncProblemForConnection,
  isConsentEndingSoon,
} from '@/features/banking/utils/bank-sync-status';
import {useSettingsView} from '@/features/settings/utils/settings-address';
import {useBankSync, useCurrentAccount} from '@/hooks/use-current-account';
import {useIsWide} from '@/hooks/use-is-wide';
import {cn} from '@/utils/cn';

import {BankDot, type NavBadge, NavItemContent} from './nav-item';
import {NAV, NAV_ITEM, PAGE_LINK, PROFILE} from './nav-look';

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

const ACCOUNTS = NAV_ITEMS[4];

const SETTINGS = '/settings';

function problemsLabel(problems: number) {
  if (problems === 0) return null;
  if (problems === 1) return 'a bank needs attention';
  return `${problems} banks need attention`;
}

function endingSoonLabel(endingSoon: number) {
  if (endingSoon === 0) return null;
  if (endingSoon === 1) return 'a bank needs reconnecting soon';
  return `${endingSoon} banks need reconnecting soon`;
}

function useNavBadges() {
  const {reviewCounts} = useGetBankTransactionReviewCounts();
  const {bankConnections} = useGetAllBankConnections();
  const review = reviewCounts?.uncategorized ?? 0;
  const connections = useBankSync() ? (bankConnections ?? []) : [];
  const problems = connections.filter(getAutomaticSyncProblemForConnection).length;
  const endingSoon = connections.filter(isConsentEndingSoon).length;
  const banksLabel = [problemsLabel(problems), endingSoonLabel(endingSoon)]
    .filter(Boolean)
    .join(' and ');
  return (item: NavItem): NavBadge | null => {
    if (item.to === '/transactions' && review > 0)
      return {count: review, label: `${review} uncategorized`};
    if (item.to === '/accounts' && banksLabel) return {count: null, label: banksLabel};
    return null;
  };
}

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
  return (
    <nav aria-label='Primary' data-testid='app-nav' className={NAV}>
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
              badge={badgeOf(item)}
              current={current}
            />
          </Link>
        );
      })}
    </nav>
  );
}

/** Accounts from Home's title row below 1000 px, where the dock leaves it out. */
export function AccountsButton({className}: {className?: string}) {
  const badge = useNavBadges()(ACCOUNTS);
  return (
    <Link
      to='/accounts'
      {...PAGE_LINK}
      aria-label={badge ? `Accounts, ${badge.label}` : 'Accounts'}
      data-testid='accounts-button'
      className={cn(ICON_BUTTON, className)}
    >
      <Wallet aria-hidden />
      {badge && <BankDot className='absolute top-1.5 right-1.5' />}
    </Link>
  );
}

function initialOf(name: string | undefined) {
  const first = name?.trim().charAt(0);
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
    </Link>
  );
}

export function AddDataButton({className}: {className?: string}) {
  const {openMenu} = useAddData();
  return <IconButton label='Add data' icon={<Plus />} onClick={openMenu} className={className} />;
}
