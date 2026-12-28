import {useLocation} from '@tanstack/react-router';
import {type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {QuickSearchContext} from '@/features/quick-search/use-quick-search';
import {isInClosingLayer, opensWithSlash} from '@/features/quick-search/utils/opens-with-slash';

const loadPanel = () => import('./quick-search');

type Asked = {open: boolean; opener: HTMLElement | null; visit: number; startText: string};

export function QuickSearchProvider({children}: {children: ReactNode}) {
  const [asked, setAsked] = useState<Asked>();
  const [Panel, setPanel] = useState<Awaited<ReturnType<typeof loadPanel>>['QuickSearch']>();
  const entry = useLocation({select: ({state}) => state.__TSR_index});
  const [shownEntry, setShownEntry] = useState(entry);
  if (entry !== shownEntry) {
    setShownEntry(entry);
    if (asked?.open) setAsked({...asked, open: false});
  }
  const typedEarly = useRef<string | null>(null);

  const actions = useMemo(() => {
    const open = async (opener: HTMLElement | null) => {
      if (typedEarly.current !== null) return;
      typedEarly.current = '';
      try {
        const {QuickSearch} = await loadPanel();
        const startText = typedEarly.current;
        setPanel(() => QuickSearch);
        setAsked((last) => ({open: true, opener, startText, visit: (last?.visit ?? 0) + 1}));
      } catch {
        notice.failure("Couldn't open search", {
          description: 'Reload the page and try again.',
          id: 'quick-search-failed',
        });
      } finally {
        typedEarly.current = null;
      }
    };
    return {
      open: (opener: HTMLElement | null) => void open(opener),
      preload: () => void loadPanel().catch(() => undefined),
    };
  }, []);

  const pressKey = useEffectEvent((event: KeyboardEvent) => {
    if (typedEarly.current !== null) {
      if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      typedEarly.current += event.key;
      return;
    }
    if (asked?.open || !opensWithSlash(event)) return;
    event.preventDefault();
    const {target} = event;
    const isOpener =
      target instanceof HTMLElement && target !== document.body && !isInClosingLayer(target);
    actions.open(isOpener ? target : null);
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => pressKey(event);
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);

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
        />
      )}
    </QuickSearchContext>
  );
}
