import {useCallback, useEffect, useMemo, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {isReportedElsewhere, reportedAsOfflineOrRateLimit} from '@/utils/api';
import {saveFailureText, saveFailureTexts} from '@/utils/save-failure';

const SHOWN = {};

type Away = {title: string; description: string};
type Known = {said?: string; away?: Away};

export function useFailureReport(
  messages: string | readonly [string, ...string[]],
  {toastId, toast: toastText}: {toastId?: string; toast?: Away} = {},
) {
  const [message, ...others] = typeof messages === 'string' ? [messages] : messages;
  const openingRef = useRef<object | null>(null);
  const [text, setText] = useState<string>();
  useEffect(
    () => () => {
      openingRef.current = null;
    },
    [],
  );

  const giveWay = useCallback(() => setText(undefined), []);

  const trackOpen = useCallback((open: boolean) => {
    openingRef.current = open ? {} : null;
    if (open) setText(undefined);
  }, []);

  const trackShown = useCallback((shown: boolean) => {
    openingRef.current = shown ? SHOWN : null;
  }, []);

  const attempt = useCallback(
    (expected: string = message) => {
      const opening = openingRef.current;
      setText(undefined);
      return (error: unknown, {said = expected, away = toastText}: Known = {}) => {
        if (isReportedElsewhere(error)) return;
        if (opening && openingRef.current === opening) setText(saveFailureText(error, said));
        else if (!reportedAsOfflineOrRateLimit(error))
          notice.failure(away?.title ?? said, {id: toastId, description: away?.description});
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
  return failure;
}
