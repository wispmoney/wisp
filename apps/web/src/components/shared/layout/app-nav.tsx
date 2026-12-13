import {Link, useLocation} from '@tanstack/react-router';
import {
  ChartColumn,
  House,
  Landmark,
  Plus,
  ReceiptText,
  Repeat,
  Settings,
  Target,
} from 'lucide-react';
import {useContext, useState} from 'react';

import Logo, {Wordmark} from '@/assets/logo';
import {CountBadge} from '@/components/shared/count-badge';
import {OfflineStatus} from '@/components/shared/offline-status';
import {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarExpand,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTooltip,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import {useAddData} from '@/features/add-data/use-add-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {
  getAutomaticSyncProblemForConnection,
  isConsentEndingSoon,
} from '@/features/banking/utils/bank-sync-status';
import {useSettingsView} from '@/features/settings/utils/settings-address';
import {useBankSync} from '@/hooks/use-current-account';
import {useHasPhoneFrame} from '@/hooks/use-has-phone-frame';
import {badgeCount} from '@/utils/badge-count';
import {cn} from '@/utils/cn';

import {SetBottomSlotContext, SetTopSlotContext} from './phone-frame-slots';

type NavItem = {
  /** Names the item's icon motion on the phone tab bar (`data-tab-icon`). */
  id: 'home' | 'transactions' | 'insights' | 'recurring' | 'accounts';
  label: string;
  to: '/' | '/transactions' | '/insights' | '/recurring' | '/accounts';
  icon: typeof House;
  /** Recurring opens from Home and Insights on phones, so it has no tab. */
  tab: boolean;
};

const navItems: NavItem[] = [
  {id: 'home', label: 'Home', to: '/', icon: House, tab: true},
  {id: 'transactions', label: 'Transactions', to: '/transactions', icon: ReceiptText, tab: true},
  {id: 'insights', label: 'Insights', to: '/insights', icon: ChartColumn, tab: true},
  {id: 'recurring', label: 'Recurring', to: '/recurring', icon: Repeat, tab: false},
  {id: 'accounts', label: 'Accounts', to: '/accounts', icon: Landmark, tab: true},
];

const SETTINGS = '/settings';

type NavBadge = {count: number | null; label: string};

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

/**
 * What needs the owner sits on the page that settles it: uncategorized transactions as a count on Transactions, a bank
 * whose automatic sync needs attention, or whose consent ends within a week, as a dot on Accounts.
 */
function useNavBadges() {
  const {reviewCounts} = useGetBankTransactionReviewCounts();
  const {bankConnections} = useGetAllBankConnections();
  // One row can be in several review groups, so the badge counts what needs the owner once per row.
  const review = reviewCounts?.uncategorized ?? 0;
  // Without bank sync, a bank left from before has no access to end or sync to fail.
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

function Badge({badge, className}: {badge: NavBadge; className?: string}) {
  return badge.count === null ? (
    <i aria-hidden='true' className={cn('size-2 shrink-0 rounded-full bg-warning', className)} />
  ) : (
    <CountBadge count={badge.count} className={className} />
  );
}

/**
 * The item's name with its badge in words, in one text so the comma follows the name directly. Its visible name and
 * badge are hidden from assistive technology instead.
 */
function BadgeLabel({label, badge}: {label: string; badge: NavBadge}) {
  return <span className='sr-only'>{`${label}, ${badge.label}`}</span>;
}

/**
 * The router marks a Link current whenever the address holds the link's own search, so Home would stay marked under
 * a Settings opened over it. A page link names `settings` as absent, which an open Settings never matches.
 */
const PAGE_LINK = {
  search: {settings: undefined},
  activeOptions: {explicitUndefined: true},
} as const;

function useIsActive() {
  // The location being opened, which Link also marks: matchRoute keeps the previous page until the next one loads.
  const pathname = useLocation({select: (location) => location.pathname});
  // While Settings is open over a page, Settings is what the navigation marks.
  const settingsOpen = useSettingsView() !== undefined;
  // Home only matches itself; every other item covers its subtree.
  return (item: NavItem) =>
    !settingsOpen &&
    (item.to === '/'
      ? pathname === '/'
      : pathname === item.to || pathname.startsWith(`${item.to}/`));
}

function HomeLink({
  className,
  logoClassName = 'size-7',
  wordmark,
}: {
  className: string;
  logoClassName?: string;
  /** Beside the symbol, the wordmark for the size it is drawn at, making the horizontal lockup. */
  wordmark?: {symbolSize: number; className: string};
}) {
  return (
    <Link
      to='/'
      aria-label='Wisp home'
      className={cn(
        'press-feedback flex shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
    >
      <Logo className={cn('shrink-0', logoClassName)} />
      {wordmark && <Wordmark symbolSize={wordmark.symbolSize} className={wordmark.className} />}
    </Link>
  );
}

/** A label that names its item while the sidebar is open and stays readable to assistive technology when collapsed. */
const LABEL = 'min-w-0 truncate group-data-[collapsible=icon]:sr-only';

export function AppSidebar() {
  const {openMenu: addData} = useAddData();
  const isActive = useIsActive();
  const badgeOf = useNavBadges();
  const {open, wide} = useSidebar();
  const expandable = wide && !open;
  const settingsActive = useSettingsView() !== undefined;

  return (
    <Sidebar data-testid='app-sidebar'>
      <SidebarHeader>
        {/* The symbol keeps one box, open or collapsed, so it stays put while the wordmark comes and goes. */}
        <div className='flex items-center justify-between gap-1'>
          {expandable ? (
            <SidebarExpand>
              <Logo className='size-6 shrink-0' />
            </SidebarExpand>
          ) : (
            <HomeLink
              logoClassName='size-6'
              wordmark={{symbolSize: 1.5, className: 'group-data-[collapsible=icon]:hidden'}}
              className='h-9 min-w-9 justify-start px-1.5 pointer-coarse:h-11 pointer-coarse:group-data-[collapsible=icon]:w-11 pointer-coarse:group-data-[collapsible=icon]:justify-center pointer-coarse:group-data-[collapsible=icon]:px-0'
            />
          )}
          <SidebarTrigger />
        </div>
        <SidebarTooltip label='Add data'>
          <SidebarAction onClick={addData}>
            <Plus aria-hidden='true' />
            <span className={LABEL}>Add data</span>
          </SidebarAction>
        </SidebarTooltip>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label='Primary'>
          <SidebarMenu>
            {navItems.map((item) => {
              const active = isActive(item);
              const badge = badgeOf(item);
              return (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                    <Link to={item.to} {...PAGE_LINK} aria-current={active ? 'page' : undefined}>
                      <span className='relative grid shrink-0 place-items-center'>
                        <item.icon className='size-4' aria-hidden='true' />
                        {badge && (
                          <span
                            aria-hidden='true'
                            className={cn(
                              'absolute -top-1 -right-1 hidden size-2 rounded-full group-data-[collapsible=icon]:block',
                              badge.count === null ? 'bg-warning' : 'bg-primary',
                            )}
                          />
                        )}
                      </span>
                      <span className={LABEL} aria-hidden={badge ? true : undefined}>
                        {item.label}
                      </span>
                      {badge && <BadgeLabel label={item.label} badge={badge} />}
                      {badge &&
                        (badge.count === null ? (
                          <Badge
                            badge={badge}
                            className='mr-1 ml-auto group-data-[collapsible=icon]:hidden'
                          />
                        ) : (
                          <span
                            aria-hidden='true'
                            className='ml-auto numeric text-label text-muted-foreground group-data-[collapsible=icon]:hidden'
                          >
                            {badgeCount(badge.count)}
                          </span>
                        ))}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
            <SidebarMenuItem>
              <SidebarMenuButton asChild aria-disabled='true'>
                <span>
                  <Target className='size-4 opacity-60' aria-hidden='true' />
                  <span className={cn(LABEL, 'opacity-60')}>Plan</span>
                  <span className='ml-auto text-label font-normal text-faint group-data-[collapsible=icon]:hidden'>
                    Coming soon
                  </span>
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={settingsActive} tooltip='Settings'>
              <Link to={SETTINGS} aria-current={settingsActive ? 'page' : undefined}>
                <Settings aria-hidden='true' />
                <span className={LABEL}>Settings</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

const HEADER_ACTION =
  'grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&_svg]:size-5';

/** Add data, on phones only: wider, the sidebar holds it. */
export function PhoneAddData({className}: {className?: string}) {
  const {openMenu: addData} = useAddData();
  return (
    <button
      type='button'
      onClick={addData}
      aria-label='Add data'
      className={cn(HEADER_ACTION, 'shrink-0 md:hidden', className)}
    >
      <Plus aria-hidden='true' />
    </button>
  );
}

/** Settings, on phones only: wider, the sidebar holds it. */
export function PhoneSettings({className}: {className?: string}) {
  return (
    <Link
      to={SETTINGS}
      aria-label='Settings'
      className={cn(HEADER_ACTION, 'shrink-0 md:hidden', className)}
    >
      <Settings aria-hidden='true' />
    </Link>
  );
}

/** The phone frame's top: the open page's title row, or a sub-page's way back and title. */
export function AppPhoneHeader() {
  return (
    <header
      data-testid='app-phone-header'
      className='group/header z-10 flex min-h-12 shrink-0 items-center border-b border-transparent bg-background transition-colors duration-200 [--page-inset:--spacing(4)] has-data-stuck:border-border has-data-sub-page-bar:border-border has-data-sub-page-bar:px-1 has-[[data-frame-slot]:empty]:hidden motion-reduce:transition-none md:hidden'
    >
      <div ref={useContext(SetTopSlotContext)} data-frame-slot='' className='contents' />
      <div className='flex items-center not-has-[[role=status]]:hidden group-not-has-data-sub-page-bar/header:pr-4'>
        <OfflineStatus />
      </div>
    </header>
  );
}

/** The phone frame's bottom, above the tab bar: what a list keeps in view under its rows. */
export function AppPhoneFooter() {
  return (
    <div
      ref={useContext(SetBottomSlotContext)}
      className='shrink-0 [--page-inset:--spacing(4)] md:hidden'
    />
  );
}

/**
 * The tab the owner has just moved to while the tab bar shows, until its arrival has played: a tab bar hidden past md
 * and shown again would otherwise start it then.
 */
function useArrivingTab(active: string | undefined) {
  const phone = useHasPhoneFrame();
  const [open, setOpen] = useState(active);
  const [arriving, setArriving] = useState<string>();
  if (active !== open) {
    setOpen(active);
    setArriving(phone ? active : undefined);
  }
  return {arriving, arrivalEnded: () => setArriving(undefined)};
}

export function AppTabBar() {
  const isActive = useIsActive();
  const badgeOf = useNavBadges();
  const tabs = navItems.filter((item) => item.tab);
  const {arriving, arrivalEnded} = useArrivingTab(tabs.find(isActive)?.to);

  return (
    <nav
      aria-label='Primary'
      data-testid='app-tab-bar'
      className='fixed inset-x-0 bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden'
    >
      <ul className='grid auto-cols-fr grid-flow-col'>
        {tabs.map((item) => {
          const active = isActive(item);
          const badge = badgeOf(item);
          return (
            <li key={item.to} className='min-w-0'>
              <Link
                to={item.to}
                {...PAGE_LINK}
                aria-current={active ? 'page' : undefined}
                data-tab=''
                data-arrived={active && arriving === item.to ? '' : undefined}
                onAnimationEnd={(event) => {
                  if (!event.currentTarget.getAnimations({subtree: true}).length) arrivalEnded();
                }}
                className={cn(
                  'flex h-14 flex-col items-center justify-center gap-1 px-1 text-caption font-medium text-muted-foreground [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                  active && 'font-semibold text-foreground',
                )}
              >
                <span className='relative grid h-7 w-14 max-w-full place-items-center'>
                  {active && (
                    <span
                      aria-hidden='true'
                      data-tab-pill=''
                      className='absolute inset-0 rounded-full bg-foreground/8'
                    />
                  )}
                  <item.icon
                    data-tab-icon={item.id}
                    className='relative size-5.5'
                    aria-hidden
                    strokeWidth={active ? 2.1 : 1.6}
                  />
                  {badge && <Badge badge={badge} className='absolute -top-1 left-1/2 ml-1.5' />}
                </span>
                <span className='max-w-full truncate' aria-hidden={badge ? true : undefined}>
                  {item.label}
                </span>
                {badge && <BadgeLabel label={item.label} badge={badge} />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
