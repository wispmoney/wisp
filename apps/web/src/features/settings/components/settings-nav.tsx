import {Link} from '@tanstack/react-router';
import {BadgeCheck, ChartColumn, ChevronRight, LifeBuoy, LogOut} from 'lucide-react';

import {SupportBanner} from '@/features/support/components/support-banner';
import {useIsOperator} from '@/hooks/use-current-account';
import {useLogOut} from '@/hooks/use-logout';
import {cn} from '@/utils/cn';

import {SETTINGS_GROUPS, type SettingsSection} from '../sections';

/** Links at the foot of the section list, to pages outside Settings. */
const SUPPORT_LINKS = [
  {to: '/help', label: 'Help and support', icon: LifeBuoy},
  {to: '/official', label: 'Official addresses', icon: BadgeCheck},
] as const;
const STATS_LINK = {to: '/stats', label: 'Stats', icon: ChartColumn} as const;

/** The support links, with the stats page first for the operator. */
function useSupportLinks() {
  return useIsOperator() ? [STATS_LINK, ...SUPPORT_LINKS] : SUPPORT_LINKS;
}

const COMING_SOON = <span className='ml-auto text-label text-muted-foreground'>Coming soon</span>;
/** A group's label, shown above it; the list it labels carries the same name for assistive technology. */
const GROUP_LABEL = 'text-body-small font-medium text-muted-foreground';

/** Every row keeps a transparent hairline so all icons share one column. */
export function SettingsSectionNav({current}: {current: SettingsSection | undefined}) {
  const supportLinks = useSupportLinks();
  return (
    <div className='sticky top-8'>
      <nav aria-label='Settings sections' className='flex flex-col gap-4'>
        {SETTINGS_GROUPS.map((group) => (
          <div key={group.label}>
            <p aria-hidden='true' className={cn(GROUP_LABEL, 'px-2.5 pb-1')}>
              {group.label}
            </p>
            <ul className='flex flex-col gap-0.5' aria-label={group.label}>
              {group.sections.map((section) => {
                if ('upcoming' in section) {
                  return (
                    <li
                      key={section.label}
                      aria-disabled='true'
                      className='flex h-8 items-center gap-3 border border-transparent px-2.5 text-body text-muted-foreground [&>svg]:size-4 [&>svg]:shrink-0'
                    >
                      <section.icon aria-hidden='true' className='opacity-60' />
                      <span className='min-w-0 truncate opacity-60'>{section.label}</span>
                      {COMING_SOON}
                    </li>
                  );
                }
                const active = section === current;
                return (
                  <li key={section.to}>
                    <Link
                      to={section.to}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex h-8 items-center gap-3 rounded-md border border-transparent px-2.5 text-body text-muted-foreground transition-colors hover:bg-sunk hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0',
                        active && 'border-border bg-card font-medium text-foreground',
                      )}
                    >
                      <section.icon aria-hidden='true' />
                      <span className='min-w-0 truncate'>{section.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        <ul className='flex flex-col gap-0.5' aria-label='Support'>
          {supportLinks.map((link) => (
            <li key={link.to}>
              <Link
                to={link.to}
                className='flex h-8 items-center gap-3 rounded-md border border-transparent px-2.5 text-body text-muted-foreground transition-colors hover:bg-sunk hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0'
              >
                <link.icon aria-hidden='true' />
                <span className='min-w-0 truncate'>{link.label}</span>
              </Link>
            </li>
          ))}
        </ul>
        <LogOutAction className='flex h-8 w-full items-center gap-3 rounded-md border border-transparent px-2.5 text-body hover:bg-sunk pointer-coarse:min-h-11 [&>svg]:size-4' />
      </nav>
    </div>
  );
}

const ROW = 'flex min-h-13 items-center gap-3 px-4 py-2';
/** The section's icon, bare in a 20px column so the labels line up. */
const ICON = 'size-5 shrink-0 text-muted-foreground';

export function SettingsSectionList() {
  const supportLinks = useSupportLinks();
  return (
    <nav aria-label='Settings sections' className='space-y-6'>
      <SupportBanner />
      {SETTINGS_GROUPS.map((group) => (
        <div key={group.label}>
          <p aria-hidden='true' className={cn(GROUP_LABEL, 'px-4 pb-2')}>
            {group.label}
          </p>
          <ul
            className='divide-y overflow-hidden rounded-lg border bg-card'
            aria-label={group.label}
          >
            {group.sections.map((section) =>
              'upcoming' in section ? (
                <li key={section.label} aria-disabled='true' className={ROW}>
                  <section.icon aria-hidden='true' className={cn(ICON, 'opacity-60')} />
                  <span className='min-w-0 flex-1 text-body font-medium opacity-60'>
                    {section.label}
                  </span>
                  {COMING_SOON}
                </li>
              ) : (
                <li key={section.to}>
                  <Link
                    to={section.to}
                    className={cn(
                      ROW,
                      'press-feedback hover:bg-sunk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                    )}
                  >
                    <section.icon aria-hidden='true' className={ICON} />
                    <span className='min-w-0 flex-1 text-body font-medium'>{section.label}</span>
                    <ChevronRight className='size-4 shrink-0 text-faint' aria-hidden='true' />
                  </Link>
                </li>
              ),
            )}
          </ul>
        </div>
      ))}
      <ul className='divide-y overflow-hidden rounded-lg border bg-card' aria-label='Support'>
        {supportLinks.map((link) => (
          <li key={link.to}>
            <Link
              to={link.to}
              className={cn(
                ROW,
                'press-feedback hover:bg-sunk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
              )}
            >
              <link.icon aria-hidden='true' className={ICON} />
              <span className='min-w-0 flex-1 text-body font-medium'>{link.label}</span>
              <ChevronRight className='size-4 shrink-0 text-faint' aria-hidden='true' />
            </Link>
          </li>
        ))}
      </ul>
      <div className='overflow-hidden rounded-lg border bg-card'>
        <LogOutAction
          className={cn(ROW, 'press-feedback w-full font-medium hover:bg-sunk [&>svg]:size-5')}
        />
      </div>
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
