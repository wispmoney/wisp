import {Link} from '@tanstack/react-router';
import {ChartColumn, ChevronRight, LogOut} from 'lucide-react';

import {GROUP_LINE, GROUP_TITLE} from '@/components/shared/property-list';
import {SearchInput} from '@/components/shared/search-input';
import {useNotificationSettings} from '@/features/notifications/api/use-notifications';
import {useBankSync, useIsOperator} from '@/hooks/use-current-account';
import {useLogOut} from '@/hooks/use-logout';
import {cn} from '@/utils/cn';

import {
  type ConditionalSetting,
  SETTINGS_GROUPS,
  type SettingSearchEntry,
  type SettingsSection,
  searchSettings,
  settingsSection,
} from '../sections';
import type {SettingsView} from '../utils/settings-address';

/** The rows Settings shows only for some owners that it shows this owner, as `NotificationSettings` decides them. */
function useShownSettings(): ReadonlySet<ConditionalSetting> {
  const bankSync = useBankSync();
  const {data: notifications} = useNotificationSettings();
  return new Set(bankSync && notifications?.publicKey ? ['bank-connection-alerts'] : []);
}

/** Opens a section in place, keeping the page underneath: Back closes Settings rather than walking through sections. */
function SectionLink({
  section,
  className,
  current,
  children,
}: {
  section: SettingsSection;
  className: string;
  current?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      to='.'
      search={(previous: Record<string, unknown>) => ({...previous, settings: section.key})}
      mask={{to: section.to}}
      state={(previous) => previous}
      replace
      resetScroll={false}
      aria-current={current ? 'page' : undefined}
      className={className}
    >
      {children}
    </Link>
  );
}

const COMING_SOON = <span className='ml-auto text-label font-normal text-faint'>Coming soon</span>;
// The app sidebar's item look (`SidebarMenuButton`), so the two lists read as one family.
const NAV_ROW =
  'flex h-8 items-center gap-2.5 rounded-md border border-transparent px-2.25 text-body-small font-medium text-muted-foreground transition-colors hover:wash-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0';
const NAV_ROW_ACTIVE = 'border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground';

/** "Search settings": while it holds text, its results stand in for the section list. */
export function SettingsSearchField({
  value,
  onValueChange,
}: {
  value: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <SearchInput
      value={value}
      onValueChange={onValueChange}
      placeholder='Search settings'
      aria-label='Search settings'
    />
  );
}

export function SettingSearchResults({
  query,
  onPick,
  className,
}: {
  query: string;
  onPick: (entry: SettingSearchEntry) => void;
  className?: string;
}) {
  const results = searchSettings(query, useShownSettings());
  if (results.length === 0)
    return (
      <p role='status' className={cn('text-body-small text-muted-foreground', className)}>
        No setting matches.
      </p>
    );
  return (
    <ul aria-label='Matching settings' className={cn('flex flex-col', className)}>
      {results.map((entry) => (
        <li key={`${entry.section}-${entry.label}`}>
          <button
            type='button'
            onClick={() => onPick(entry)}
            className='flex min-h-8 w-full flex-col rounded-md px-2.5 py-1 text-left transition-colors hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11'
          >
            <span className='text-body'>{entry.label}</span>
            <span className='text-label text-muted-foreground'>
              {settingsSection(entry.section).label}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The section list beside a section, on desktop. */
export function SettingsSectionNav({current}: {current: SettingsView}) {
  const isOperator = useIsOperator();
  return (
    <nav aria-label='Settings sections' className='flex flex-1 flex-col gap-4'>
      {SETTINGS_GROUPS.map((group) => (
        <div key={group.label}>
          <p aria-hidden='true' className={cn(GROUP_TITLE, 'px-2.5 pb-1')}>
            {group.label}
          </p>
          <ul className='flex flex-col gap-0.5' aria-label={group.label}>
            {group.sections.map((section) => {
              if ('upcoming' in section) {
                return (
                  <li
                    key={section.label}
                    aria-disabled='true'
                    className='flex h-8 items-center gap-2.5 border border-transparent px-2.25 text-body-small font-medium text-muted-foreground [&>svg]:size-4 [&>svg]:shrink-0'
                  >
                    <section.icon aria-hidden='true' className='opacity-60' />
                    <span className='min-w-0 truncate opacity-60'>{section.label}</span>
                    {COMING_SOON}
                  </li>
                );
              }
              const active = section.key === current;
              return (
                <li key={section.to}>
                  <SectionLink
                    section={section}
                    current={active}
                    className={cn(NAV_ROW, active && NAV_ROW_ACTIVE)}
                  >
                    <section.icon aria-hidden='true' />
                    <span className='min-w-0 truncate'>{section.label}</span>
                  </SectionLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {isOperator && (
        <ul className='flex flex-col gap-0.5' aria-label='Operator'>
          <li>
            <Link to='/stats' className={NAV_ROW}>
              <ChartColumn aria-hidden='true' />
              <span className='min-w-0 truncate'>Stats</span>
            </Link>
          </li>
        </ul>
      )}
      <div className='mt-auto border-t pt-3'>
        <LogOutAction className='flex h-8 w-full items-center gap-2.5 rounded-md border border-transparent px-2.25 text-body-small font-medium hover:wash-hover pointer-coarse:min-h-11 [&>svg]:size-4' />
      </div>
    </nav>
  );
}

/** Its content lines up with the page's own edge; only the pressed wash reaches past it. */
const ROW = '-mx-2 flex min-h-13 items-center gap-3 rounded-md px-2 py-2';
/** The section's icon, bare in a 20px column so the labels line up. */
const ICON = 'size-5 shrink-0 text-muted-foreground';

/** The section list Settings opens on, on phones; a section opens in its place. */
export function SettingsSectionList() {
  const isOperator = useIsOperator();
  return (
    <nav aria-label='Settings sections' className='space-y-6'>
      {SETTINGS_GROUPS.map((group) => (
        <div key={group.label}>
          <p aria-hidden='true' className={cn(GROUP_LINE, GROUP_TITLE)}>
            {group.label}
          </p>
          <ul className='divide-y divide-border/60' aria-label={group.label}>
            {group.sections.map((section) =>
              'upcoming' in section ? (
                <li key={section.label} aria-disabled='true'>
                  <div className={ROW}>
                    <section.icon aria-hidden='true' className={cn(ICON, 'opacity-60')} />
                    <span className='min-w-0 flex-1 text-body font-medium opacity-60'>
                      {section.label}
                    </span>
                    {COMING_SOON}
                  </div>
                </li>
              ) : (
                <li key={section.to}>
                  <SectionLink
                    section={section}
                    className={cn(
                      ROW,
                      'press-feedback hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                    )}
                  >
                    <section.icon aria-hidden='true' className={ICON} />
                    <span className='min-w-0 flex-1 text-body font-medium'>{section.label}</span>
                    <ChevronRight className='size-4 shrink-0 text-faint' aria-hidden='true' />
                  </SectionLink>
                </li>
              ),
            )}
          </ul>
        </div>
      ))}
      {isOperator && (
        <ul aria-label='Operator'>
          <li>
            <Link
              to='/stats'
              className={cn(
                ROW,
                'press-feedback hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
              )}
            >
              <ChartColumn aria-hidden='true' className={ICON} />
              <span className='min-w-0 flex-1 text-body font-medium'>Stats</span>
              <ChevronRight className='size-4 shrink-0 text-faint' aria-hidden='true' />
            </Link>
          </li>
        </ul>
      )}
      <LogOutAction
        className={cn(
          ROW,
          'press-feedback w-[calc(100%+(--spacing(4)))] font-medium hover:wash-hover [&>svg]:size-5',
        )}
      />
    </nav>
  );
}

function LogOutAction({className}: {className: string}) {
  const {logOut, isPending} = useLogOut();
  return (
    <button
      type='button'
      onClick={() => void logOut()}
      disabled={isPending}
      className={cn(
        'touch-manipulation text-left text-destructive transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&>svg]:shrink-0',
        className,
      )}
      data-testid='log-out-button'
    >
      <LogOut aria-hidden='true' />
      Log out
    </button>
  );
}
