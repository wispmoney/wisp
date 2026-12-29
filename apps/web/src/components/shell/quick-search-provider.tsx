import {useLocation, useRouter} from '@tanstack/react-router';
import {type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {useWide} from '@/components/core/use-wide';
import {QuickSearchContext} from '@/features/quick-search/use-quick-search';
import {
  isInClosingLayer,
  isSearchChord,
  opensSearch,
} from '@/features/quick-search/utils/search-keys';
import {useLateOpening} from '@/hooks/use-late-opening';

const loadPanel = () => import('./quick-search');
const isEscape = ({key}: KeyboardEvent) => key === 'Escape';

type Asked = {open: boolean; opener: HTMLElement | null; visit: number; startText: string};

export function QuickSearchProvider({children}: {children: ReactNode}) {
  const wide = useWide();
  const [asked, setAsked] = useState<Asked>();
  const [Panel, setPanel] = useState<Awaited<ReturnType<typeof loadPanel>>['QuickSearch']>();
  const {history} = useRouter();
  const page = useLocation({select: ({pathname}) => pathname});
  const [shownPage, setShownPage] = useState(page);
  if (page !== shownPage) {
    setShownPage(page);
    if (asked?.open) setAsked({...asked, open: false});
  }
  if (!wide && asked?.open) setAsked({...asked, open: false});
  const lateButton = useRef<HTMLElement>(null);
  const opening = useLateOpening(lateButton, isEscape);
  const typed = useRef('');
  const isChordOurs = useRef(false);

  const actions = useMemo(() => {
    const open = async (opener: HTMLElement | null, searchButton: HTMLElement | null) => {
      if (opening.isWaiting()) return;
      const isWanted = opening.start();
      lateButton.current = searchButton;
      typed.current = '';
      try {
        const {QuickSearch} = await loadPanel();
        if (!isWanted()) return;
        const startText = typed.current;
        setPanel(() => QuickSearch);
        setAsked((last) => ({
          open: true,
          opener,
          startText,
          visit: (last?.visit ?? 0) + 1,
        }));
      } catch {
        if (isWanted())
          notice.failure("Couldn't open search", {
            description: 'Reload the page and try again.',
            id: 'quick-search-failed',
          });
      } finally {
        if (isWanted()) opening.cancel();
      }
    };
    return {
      open: (button: HTMLElement) => void open(button, button),
      openByKey: (focused: HTMLElement | null) => void open(focused, null),
      preload: () => void loadPanel().catch(() => undefined),
    };
  }, [opening]);

  const pressKey = useEffectEvent((event: KeyboardEvent) => {
    const isOpening = opening.isWaiting();
    const isChord = isSearchChord(event);
    if (isChord && event.repeat) {
      if (isChordOurs.current) event.preventDefault();
      return;
    }
    const closes = isChord && Boolean(isOpening || asked?.open);
    const opens = wide && !isOpening && !asked?.open && opensSearch(event);
    if (isChord) isChordOurs.current = closes || opens;
    if (closes) {
      event.preventDefault();
      if (isOpening) opening.cancel();
      else if (asked) setAsked({...asked, open: false});
      return;
    }
    if (isOpening) {
      if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      typed.current += event.key;
      return;
    }
    if (!opens) return;
    event.preventDefault();
    const {target} = event;
    const isOpener =
      target instanceof HTMLElement && target !== document.body && !isInClosingLayer(target);
    actions.openByKey(isOpener ? target : null);
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => pressKey(event);
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);
  useEffect(
    () =>
      history.subscribe(({action}) => {
        if (action.type === 'PUSH' || action.type === 'REPLACE') return;
        setAsked((now) => now && {...now, open: false});
      }),
    [history],
  );
  useEffect(() => opening.cancel, [page, wide, opening]);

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
