import type {ParsedLocation} from '@tanstack/react-router';
import {useEffect} from 'react';

import {useReturnFocus} from '@/hooks/use-return-focus';

const LINKS = 'a[href]';
const isInSettings = (pathname: string) => /\/settings(\/|$)/.test(pathname);

const leavesSettings = ({
  fromLocation,
  toLocation,
}: {
  fromLocation?: ParsedLocation;
  toLocation: ParsedLocation;
}) => {
  const origin = fromLocation?.state.settings?.from;
  return origin?.index === toLocation.state.__TSR_index && !isInSettings(toLocation.pathname);
};

export function SettingsReturnFocus() {
  const remember = useReturnFocus('Settings', leavesSettings);
  useEffect(() => {
    const onClick = ({target}: MouseEvent) => {
      const link = target instanceof Element && target.closest<HTMLAnchorElement>(LINKS);
      if (!link) return;
      const isInside = link.closest('[data-settings]') !== null;
      const leadsInside = isInSettings(link.pathname);
      const staysInside = leadsInside && isInSettings(window.location.pathname);
      if (isInside !== leadsInside && !staysInside) remember({currentTarget: link});
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [remember]);
  return null;
}
