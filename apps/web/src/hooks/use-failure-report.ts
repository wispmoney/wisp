import {useCallback, useEffect, useMemo, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {reportedAsOfflineOrRateLimit, wasToasted} from '@/utils/api';
import {saveFailureText, saveFailureTexts} from '@/utils/save-failure';

export function useFailureReport(
  message: string,
  {
    toastId,
    toast: toastText,
  }: {toastId?: string; toast?: {title: string; description: string}} = {},
) {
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

  const attempt = useCallback(() => {
    const opening = openingRef.current;
    setText(undefined);
    return (error: unknown) => {
      if (wasToasted(error)) return;
      if (opening && openingRef.current === opening) setText(saveFailureText(error, message));
      else if (!reportedAsOfflineOrRateLimit(error))
        notice.failure(toastText?.title ?? message, {
          id: toastId,
          description: toastText?.description,
        });
    };
  }, [message, toastId, toastText]);

  const inPlace = useMemo(() => ({text, room: saveFailureTexts(message)}), [message, text]);

  return {failed: text !== undefined, inPlace, giveWay, trackOpen, attempt};
}
