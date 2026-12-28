import {useLocation} from '@tanstack/react-router';
import {type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {useWide} from '@/components/core/use-wide';
import {QuickSearchContext} from '@/features/quick-search/use-quick-search';
import {
  isInClosingLayer,
  isSearchChord,
  opensSearch,
} from '@/features/quick-search/utils/search-keys';

const loadPanel = () => import('./quick-search');

type Asked = {open: boolean; opener: HTMLElement | null; visit: number; startText: string};

export function QuickSearchProvider({children}: {children: ReactNode}) {
  const wide = useWide();
  const [asked, setAsked] = useState<Asked>();
  const [Panel, setPanel] = useState<Awaited<ReturnType<typeof loadPanel>>['QuickSearch']>();
  const index = useLocation({select: ({state}) => state.__TSR_index});
  const page = useLocation({select: ({pathname}) => pathname});
  const [shown, setShown] = useState({index, page, timesLeft: 0});
  if (index !== shown.index || page !== shown.page) {
    const isLeaving = page !== shown.page || index < shown.index;
    setShown({index, page, timesLeft: shown.timesLeft + Number(isLeaving)});
    if (isLeaving && asked?.open) setAsked({...asked, open: false});
  }
  if (!wide && asked?.open) setAsked({...asked, open: false});
  const waiting = useRef<{typed: string} | null>(null);

  const actions = useMemo(() => {
    const open = async (opener: HTMLElement | null) => {
      if (waiting.current) return;
      const opening = {typed: ''};
      waiting.current = opening;
      const isWanted = () => waiting.current === opening;
      try {
        const {QuickSearch} = await loadPanel();
        if (!isWanted()) return;
        setPanel(() => QuickSearch);
        setAsked((last) => ({
          open: true,
          opener,
          startText: opening.typed,
          visit: (last?.visit ?? 0) + 1,
        }));
      } catch {
        if (isWanted())
          notice.failure("Couldn't open search", {
            description: 'Reload the page and try again.',
            id: 'quick-search-failed',
          });
      } finally {
        if (isWanted()) waiting.current = null;
      }
    };
    return {
      open: (opener: HTMLElement | null) => void open(opener),
      preload: () => void loadPanel().catch(() => undefined),
    };
  }, []);

  const pressKey = useEffectEvent((event: KeyboardEvent) => {
    const opening = waiting.current;
    if ((opening || asked?.open) && isSearchChord(event)) {
      event.preventDefault();
      if (event.repeat) return;
      if (opening) waiting.current = null;
      else if (asked) setAsked({...asked, open: false});
      return;
    }
    if (opening) {
      if (event.key === 'Escape') waiting.current = null;
      if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      opening.typed += event.key;
      return;
    }
    if (!wide || asked?.open || !opensSearch(event)) return;
    event.preventDefault();
    const {target} = event;
    const isOpener =
      target instanceof HTMLElement && target !== document.body && !isInClosingLayer(target);
    actions.open(isOpener ? target : null);
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => pressKey(event);
    const goElsewhere = () => (waiting.current = null);
    document.addEventListener('keydown', press);
    document.addEventListener('focusin', goElsewhere);
    return () => {
      document.removeEventListener('keydown', press);
      document.removeEventListener('focusin', goElsewhere);
    };
  }, []);
  useEffect(() => {
    waiting.current = null;
  }, [shown.timesLeft, wide]);

  return (
    <QuickSearchContext value={actions}>
      {children}
      {asked && Panel && (
        <Panel
          key={asked.visit}
          open={asked.open}
          opener={asked.opener}
          startText={asked.startText}
          onClose={() => setAsked({...asked, open: false})}
          onClosed={() => setAsked((now) => (now?.open ? now : undefined))}
        />
      )}
    </QuickSearchContext>
  );
}
