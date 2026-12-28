import {Link, useLocation} from '@tanstack/react-router';
import {UserRound} from 'lucide-react';
import type {ComponentProps} from 'react';

import {useCurrentAccount} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';
import {isInSettings} from '@/utils/is-in-settings';

import {PROFILE, PROFILE_MARK, initialOf} from './profile-look';

export function ProfileButton({className, ...props}: Omit<ComponentProps<'a'>, 'href'>) {
  const settingsOpen = useLocation({
    select: ({pathname}) => isInSettings(pathname),
  });
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  return (
    <Link
      {...props}
      to='/settings'
      replace={settingsOpen}
      state={settingsOpen || undefined}
      aria-label='Settings'
      aria-current={settingsOpen ? 'page' : undefined}
      data-testid='profile-button'
      className={cn(PROFILE, className)}
    >
      {currentAccount ? (
        initialOf(currentAccount.email)
      ) : (
        <UserRound aria-hidden className='size-soft-glyph icon-stroke' />
      )}
      <span aria-hidden className={PROFILE_MARK} />
    </Link>
  );
}
