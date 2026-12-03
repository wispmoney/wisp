import {Link} from '@tanstack/react-router';
import {ChartColumn, ChevronRight, LogOut} from 'lucide-react';

import {buttonVariants} from '@/components/ui/button';
import {SupportBanner} from '@/features/support/components/support-banner';
import {useIsOperator} from '@/hooks/use-current-account';
import {useLogOut} from '@/hooks/use-logout';
import {cn} from '@/utils/cn';

import {SETTINGS_GROUPS, type SettingsSection} from '../sections';

const STATS_LINK = {to: '/stats', label: 'Stats', icon: ChartColumn} as const;

/** The operator's stats page; no one else gets a link. */
function useSupportLinks() {
  return useIsOperator() ? [STATS_LINK] : [];
}

/** Pages to read, which open in a new tab as the website's pages will. */
const DOCUMENT_LINKS = [
  {href: '/help', label: 'Help'},
  {href: '/privacy', label: 'Privacy notice'},
  {href: '/terms', label: 'Terms'},
] as const;

/** Help, the privacy notice and Terms, in a new tab: small links on desktop, one row of full-width buttons on phones. */
function DocumentLinks({className, buttons = false}: {className?: string; buttons?: boolean}) {
  return (
    <ul
      aria-label='About Wisp'
      className={cn(buttons ? 'grid grid-cols-3 gap-2' : 'flex flex-wrap gap-x-4', className)}
    >
      {DOCUMENT_LINKS.map(({href, label}) => (
        <li key={href}>
          <a
            href={href}
            target='_blank'
            rel='noreferrer'
            className={
              buttons
                ? cn(
                    buttonVariants({variant: 'ghost'}),
                    'h-11 w-full px-1 text-body-small text-muted-foreground',
                  )
                : 'inline-flex min-h-8 items-center text-body-small text-muted-foreground underline decoration-muted underline-offset-4 hover:text-foreground hover:decoration-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center'
            }
          >
            {label}
            <span className='sr-only'> (opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );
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
                        'flex h-8 items-center gap-3 rounded-md border border-transparent px-2.5 text-body text-muted-foreground transition-colors hover:wash-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0',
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
        {supportLinks.length > 0 && (
          <ul className='flex flex-col gap-0.5' aria-label='Operator'>
            {supportLinks.map((link) => (
              <li key={link.to}>
                <Link
                  to={link.to}
                  className='flex h-8 items-center gap-3 rounded-md border border-transparent px-2.5 text-body text-muted-foreground transition-colors hover:wash-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0'
                >
                  <link.icon aria-hidden='true' />
                  <span className='min-w-0 truncate'>{link.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <LogOutAction className='flex h-8 w-full items-center gap-3 rounded-md border border-transparent px-2.5 text-body hover:wash-hover pointer-coarse:min-h-11 [&>svg]:size-4' />
        <DocumentLinks className='px-2.5' />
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
                      'press-feedback hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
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
      {supportLinks.length > 0 && (
        <ul className='divide-y overflow-hidden rounded-lg border bg-card' aria-label='Operator'>
          {supportLinks.map((link) => (
            <li key={link.to}>
              <Link
                to={link.to}
                className={cn(
                  ROW,
                  'press-feedback hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                )}
              >
                <link.icon aria-hidden='true' className={ICON} />
                <span className='min-w-0 flex-1 text-body font-medium'>{link.label}</span>
                <ChevronRight className='size-4 shrink-0 text-faint' aria-hidden='true' />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className='overflow-hidden rounded-lg border bg-card'>
        <LogOutAction
          className={cn(ROW, 'press-feedback w-full font-medium hover:wash-hover [&>svg]:size-5')}
        />
      </div>
      <DocumentLinks buttons />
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
