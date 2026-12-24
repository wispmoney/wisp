import {useCallback, useEffect, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {wasToasted} from '@/utils/api';

export function useFailureReport(
  message: string,
  {
    toastId,
    toast: toastText,
  }: {toastId?: string; toast?: {title: string; description: string}} = {},
) {
  const openingRef = useRef<object | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(
    () => () => {
      openingRef.current = null;
    },
    [],
  );

  const trackOpen = useCallback((open: boolean) => {
    openingRef.current = open ? {} : null;
    if (open) setFailed(false);
  }, []);

  const attempt = useCallback(() => {
    const opening = openingRef.current;
    setFailed(false);
    return (error: unknown) => {
      if (wasToasted(error)) return;
      if (opening && openingRef.current === opening) setFailed(true);
      else
        notice.failure(toastText?.title ?? message, {
          id: toastId,
          description: toastText?.description,
        });
    };
  }, [message, toastId, toastText]);

  return {failed, trackOpen, attempt};
}
