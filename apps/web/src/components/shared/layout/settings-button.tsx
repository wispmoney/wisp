import {useLocation} from '@tanstack/react-router';
import {Settings} from 'lucide-react';
import type {ComponentProps} from 'react';

import {IconLink, PlaceMark} from '@/components/core/icon-button';
import {isInSettings} from '@/utils/is-in-settings';

export function SettingsButton(props: Omit<ComponentProps<'a'>, 'href'>) {
  const settingsOpen = useLocation({
    select: ({pathname}) => isInSettings(pathname),
  });
  return (
    <IconLink
      {...props}
      variant='place'
      label='Settings'
      icon={<Settings aria-hidden />}
      mark={<PlaceMark />}
      to='/settings'
      replace={settingsOpen}
      state={settingsOpen || undefined}
      aria-current={settingsOpen ? 'page' : undefined}
    />
  );
}
