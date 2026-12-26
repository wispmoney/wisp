import {useEffect} from 'react';

import {useReturnFocus} from '@/hooks/use-return-focus';

const LINKS = 'a[href]';

export function SettingsReturnFocus() {
  const remember = useReturnFocus('Settings');
  useEffect(() => {
    const onClick = ({target}: MouseEvent) => {
      const link = target instanceof Element && target.closest<HTMLAnchorElement>(LINKS);
      if (!link) return;
      const isInside = link.closest('[data-settings]') !== null;
      const leadsInside = /\/settings(\/|$)/.test(link.pathname);
      if (isInside !== leadsInside) remember({currentTarget: link});
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [remember]);
  return null;
}
