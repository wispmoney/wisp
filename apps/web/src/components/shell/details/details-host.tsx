import {useMatches, useRouter} from '@tanstack/react-router';
import {useEffect, useState} from 'react';

import {notice} from '@/components/core/notice';
import {useLazyCode} from '@/hooks/use-lazy-code';
import {DETAILS_KINDS, shownDetails} from '@/utils/details-address';

import {DETAILS_PARTS, preloadDetails} from './details-code';

const AFTER_FIRST_VIEW_MS = 1000;

const preloadAll = () => {
  for (const kind of DETAILS_KINDS) void preloadDetails(kind);
};

export function DetailsHost() {
  const {history} = useRouter();
  const open = useMatches({select: (matches) => shownDetails(matches) !== undefined});
  const [wasOpened, setWasOpened] = useState(open);
  if (open && !wasOpened) setWasOpened(true);
  const {content: parts, failure} = useLazyCode(DETAILS_PARTS, open, {reloadsItself: true});

  useEffect(() => {
    const timer = window.setTimeout(preloadAll, AFTER_FIRST_VIEW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const cannotOpen = open && failure !== undefined;
  useEffect(() => {
    if (!cannotOpen) return;
    notice.failure("Couldn't open the details", {
      description: 'Reload the page and try again.',
      id: 'details-failed',
    });
    if (history.canGoBack()) history.back();
  }, [cannotOpen, history]);

  return wasOpened && parts && <parts.DetailsSheet />;
}
