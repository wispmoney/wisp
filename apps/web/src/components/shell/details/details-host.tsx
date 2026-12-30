import {
  type HistoryState,
  type NavigateOptions,
  useMatches,
  useRouter,
} from '@tanstack/react-router';
import {useEffect, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {useLazyCode} from '@/hooks/use-lazy-code';
import {DETAILS_KINDS, shownDetails} from '@/utils/details-address';
import {withoutDetails} from '@/utils/details-trail';

import {DETAILS_PARTS, preloadDetails} from './details-code';

const AFTER_FIRST_VIEW_MS = 1000;

const preloadAll = () => {
  for (const kind of DETAILS_KINDS) void preloadDetails(kind);
};

export function DetailsHost() {
  const router = useRouter();
  const wasPushed = useRef(false);
  useEffect(
    () => router.history.subscribe(({action}) => (wasPushed.current = action.type === 'PUSH')),
    [router],
  );
  const open = useMatches({select: (matches) => shownDetails(matches) !== undefined});
  const [wasOpened, setWasOpened] = useState(open);
  if (open && !wasOpened) setWasOpened(true);
  const {content: parts, failure} = useLazyCode(DETAILS_PARTS, open, {
    reloadsItself: true,
    waitsUntilNeeded: true,
  });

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
    if (wasPushed.current) return router.history.back();
    const {pathname, search} = router.latestLocation;
    void router.navigate({
      to: pathname,
      search: withoutDetails(pathname, search),
      state: (shown: HistoryState) => ({...shown, details: undefined}),
      replace: true,
      resetScroll: false,
    } as NavigateOptions);
  }, [cannotOpen, router]);

  return wasOpened && parts && <parts.DetailsSheet />;
}
