import {useCallback, useEffect, useMemo, useReducer, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {withoutAccountNumbers} from '@/utils/account-numbers';
import {isReportedElsewhere, reportedAsOfflineOrRateLimit, wasToasted} from '@/utils/api';
import {useAmountsHidden} from '@/utils/hidden-amounts';
import {isPageChanging, oncePageLands} from '@/utils/page-changes';
import {saveFailureText, saveFailureTexts} from '@/utils/save-failure';

const SHOWN = {};

type Away = {title: string; description: string};
type Known = {said?: string; away?: Away; show?: (text: string) => void};

const isAlwaysLive = () => true;

export function useFailureReport(
  messages: string | readonly [string, ...string[]],
  {
    toastId,
    toast: toastText,
    isLive = isAlwaysLive,
  }: {toastId?: string; toast?: Away; isLive?: () => boolean} = {},
) {
  const [message, ...others] = typeof messages === 'string' ? [messages] : messages;
  const openingRef = useRef<object | null>(null);
  const [failure, setFailure] = useState<{error: unknown; said: string}>();
  useAmountsHidden();
  const text = failure && withoutAccountNumbers(failure.said);
  const undecided = useRef(new Set<() => void>());
  const [landings, addLanding] = useReducer((count: number) => count + 1, 0);
  const decide = useCallback(() => {
    const reports = [...undecided.current];
    undecided.current.clear();
    for (const report of reports) report();
  }, []);
  useEffect(() => {
    if (landings > 0) decide();
  }, [landings, decide]);
  useEffect(
    () => () => {
      openingRef.current = null;
      decide();
    },
    [decide],
  );

  const giveWay = useCallback(() => setFailure(undefined), []);

  const trackOpen = useCallback((open: boolean) => {
    openingRef.current = open ? {} : null;
    if (open) setFailure(undefined);
  }, []);

  const trackShown = useCallback((shown: boolean) => {
    openingRef.current = shown ? SHOWN : null;
  }, []);

  const attempt = useCallback(
    (expected: string = message) => {
      const opening = openingRef.current;
      setFailure(undefined);
      return (error: unknown, {said: words = expected, away = toastText, show}: Known = {}) => {
        if (wasToasted(error)) return;
        const isShown = () => opening !== null && openingRef.current === opening && isLive();
        const report = () => {
          const text = saveFailureText(error, words);
          if (isShown()) (show ?? ((said) => setFailure({error, said})))(text);
          else if (!reportedAsOfflineOrRateLimit(error))
            notice.failure(away?.title ?? words, {id: toastId, description: away?.description});
        };
        if (!isShown() || !isPageChanging()) return report();
        undecided.current.add(report);
        oncePageLands(addLanding);
      };
    },
    [isLive, message, toastId, toastText],
  );

  const longer = others.join('\n');
  const inPlace = useMemo(() => {
    const [first, ...rest] = saveFailureTexts(message);
    return {text, room: [first, ...longer.split('\n').filter(Boolean), ...rest] as const};
  }, [message, longer, text]);

  return {
    failed: failure !== undefined,
    error: failure?.error,
    inPlace,
    giveWay,
    trackOpen,
    trackShown,
    attempt,
  };
}

export function useFailureInPlace(...options: Parameters<typeof useFailureReport>) {
  const failure = useFailureReport(...options);
  const {trackShown} = failure;
  useEffect(() => trackShown(true), [trackShown]);
  const attempt: typeof failure.attempt = (expected) => {
    const report = failure.attempt(expected);
    return (error, known) => {
      if (!isReportedElsewhere(error)) report(error, known);
    };
  };
  return {...failure, attempt};
}
