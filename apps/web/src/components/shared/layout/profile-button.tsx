import {Link} from '@tanstack/react-router';
import {UserRound} from 'lucide-react';
import type {ComponentProps} from 'react';

import {useCurrentAccount} from '@/hooks/use-current-account';
import {useSettingsView} from '@/hooks/use-settings-view';
import {cn} from '@/utils/cn';

import {PROFILE, PROFILE_MARK} from './profile-look';

function initialOf(name: string | undefined) {
  const [first] = name?.trim() ?? '';
  return first ? first.toLocaleUpperCase() : undefined;
}

export function ProfileButton({className, ...props}: Omit<ComponentProps<'a'>, 'href'>) {
  const settingsOpen = useSettingsView() !== undefined;
  const initial = initialOf(useCurrentAccount({skipFetch: true}).currentAccount?.name);
  return (
    <Link
      {...props}
      to='/settings'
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
