import type {HistoryState} from '@tanstack/react-router';
import {ChartColumn, CircleHelp, LogOut} from 'lucide-react';
import type {Ref} from 'react';

import {Row, RowLink} from '@/components/core/row';
import {PROFILE_INITIAL, initialOf} from '@/components/shared/layout/profile-look';
import {useCurrentAccount, useIsOperator} from '@/hooks/use-current-account';
import {useIsWide} from '@/hooks/use-is-wide';
import {useLogOut} from '@/hooks/use-logout';

import {
  PROFILE_SECTION,
  SETTINGS_GROUPS,
  type SettingsSection,
  type SettingsSectionKey,
} from '../sections';

function useSectionLink(current: SettingsSectionKey | undefined) {
  const wide = useIsWide();
  return (section: SettingsSection) => ({
    to: section.to,
    replace: wide,
    state: ({settings, ...previous}: HistoryState) => ({
      ...previous,
      settings: settings && {...settings, afterList: wide ? settings.afterList : true},
    }),
    selected: section.key === current,
    'aria-current': section.key === current ? ('page' as const) : undefined,
  });
}

function Identity({current}: {current: SettingsSectionKey | undefined}) {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const link = useSectionLink(current)(PROFILE_SECTION);
  const wide = useIsWide();
  if (!currentAccount) return null;
  const {name, email} = currentAccount;
  const under = wide ? <span aria-hidden>Profile</span> : email;
  return (
    <RowLink
      look='place'
      {...link}
      leading={
        <span aria-hidden className={PROFILE_INITIAL}>
          {initialOf(name) ?? <PROFILE_SECTION.icon />}
        </span>
      }
      title={
        <>
          {name || email}
          <span className='sr-only'> Profile</span>
        </>
      }
      detail={wide || name ? under : undefined}
    />
  );
}

export function SectionList({
  ref,
  current,
}: {
  ref?: Ref<HTMLElement>;
  current: SettingsSectionKey | undefined;
}) {
  const isOperator = useIsOperator();
  const linkTo = useSectionLink(current);
  return (
    <nav ref={ref} aria-label='Settings sections'>
      <Identity current={current} />
      {SETTINGS_GROUPS.map(({label, sections}) => (
        <div key={label} className='mt-6'>
          <p aria-hidden className='pb-1.5 font-text text-group text-ink-quiet'>
            {label}
          </p>
          <ul aria-label={label}>
            {sections.map((section) => (
              <li key={section.key}>
                <RowLink
                  look='place'
                  {...linkTo(section)}
                  leading={<section.icon aria-hidden />}
                  title={section.label}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
      <ul aria-label='More' className='mt-3 border-t border-rule pt-3'>
        {isOperator && (
          <li>
            <RowLink look='place' to='/stats' leading={<ChartColumn aria-hidden />} title='Stats' />
          </li>
        )}
        <li>
          <RowLink look='place' to='/help' leading={<CircleHelp aria-hidden />} title='Help' />
        </li>
      </ul>
      <LogOutAction />
    </nav>
  );
}

function LogOutAction() {
  const {logOut, isPending} = useLogOut();
  return (
    <Row
      look='place'
      leading={<LogOut aria-hidden />}
      title='Log out'
      icon={false}
      disabled={isPending}
      onClick={() => void logOut()}
      data-testid='log-out-button'
    />
  );
}
