import {useCallback, useEffect, useMemo, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {withoutAccountNumbers} from '@/utils/account-numbers';
import {
  NetworkError,
  isReportedElsewhere,
  reportedAsOfflineOrRateLimit,
  wasToasted,
} from '@/utils/api';
import {useAmountsHidden} from '@/utils/hidden-amounts';
import {saveFailureText, saveFailureTexts} from '@/utils/save-failure';

const SHOWN = {};

type Away = {title: string; description: string};
type Known = {said?: string; away?: Away; outcomeRead?: boolean};

export function useFailureReport(
  messages: string | readonly [string, ...string[]],
  {toastId, toast: toastText}: {toastId?: string; toast?: Away} = {},
) {
  const [message, ...others] = typeof messages === 'string' ? [messages] : messages;
  const openingRef = useRef<object | null>(null);
  const [said, setSaid] = useState<string>();
  useAmountsHidden();
  const text = said && withoutAccountNumbers(said);
  useEffect(
    () => () => {
      openingRef.current = null;
    },
    [],
  );

  const giveWay = useCallback(() => setSaid(undefined), []);

  const trackOpen = useCallback((open: boolean) => {
    openingRef.current = open ? {} : null;
    if (open) setSaid(undefined);
  }, []);

  const trackShown = useCallback((shown: boolean) => {
    openingRef.current = shown ? SHOWN : null;
  }, []);

  const attempt = useCallback(
    (expected: string = message) => {
      const opening = openingRef.current;
      setSaid(undefined);
      return (
        error: unknown,
        {said: words = expected, away = toastText, outcomeRead = false}: Known = {},
      ) => {
        if (wasToasted(error)) return;
        const isKnownUnsaved = outcomeRead && error instanceof NetworkError && error.sent;
        if (opening && openingRef.current === opening)
          setSaid(isKnownUnsaved ? words : saveFailureText(error, words));
        else if (isKnownUnsaved || !reportedAsOfflineOrRateLimit(error))
          notice.failure(away?.title ?? words, {id: toastId, description: away?.description});
      };
    },
    [message, toastId, toastText],
  );

  const longer = others.join('\n');
  const inPlace = useMemo(() => {
    const [first, ...rest] = saveFailureTexts(message);
    return {text, room: [first, ...longer.split('\n').filter(Boolean), ...rest] as const};
  }, [message, longer, text]);

  return {failed: text !== undefined, inPlace, giveWay, trackOpen, trackShown, attempt};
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
