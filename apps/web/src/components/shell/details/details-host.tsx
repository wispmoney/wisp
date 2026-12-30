import {useMatches} from '@tanstack/react-router';
import {useEffect, useState} from 'react';

import {DETAILS_KINDS, shownDetails} from '@/utils/details-address';

import {DetailsSheet, loadDetailsCode} from './details-code';

const AFTER_FIRST_VIEW_MS = 1000;

const preloadDetails = () => {
  for (const kind of DETAILS_KINDS) void loadDetailsCode(kind);
};

export function DetailsHost() {
  const open = useMatches({select: (matches) => shownDetails(matches) !== undefined});
  const [wasOpened, setWasOpened] = useState(open);
  if (open && !wasOpened) setWasOpened(true);

  useEffect(() => {
    const timer = window.setTimeout(preloadDetails, AFTER_FIRST_VIEW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return wasOpened && <DetailsSheet />;
}
