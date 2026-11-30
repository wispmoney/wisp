import {useCallback, useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {wasToasted} from '@/utils/api';

/**
 * Reports a failed request once: as `failed`, for an inline alert, while the opening of the surface it started in is
 * still showing; as a toast once that surface has closed, unmounted or opened afresh. A failure the api wrapper
 * already toasted is not reported again. `toast` gives the toast its own title and muted second line.
 */
export function useFailureReport(
  message: string,
  {
    toastId,
    toast: toastText,
  }: {toastId?: string; toast?: {title: string; description: string}} = {},
) {
  // A new object per opening, so a request outliving its opening never reports into the next one.
  const openingRef = useRef<object | null>(null);
  const [failed, setFailed] = useState(false);
  // Leaving the page unmounts the surface without closing it.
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

  /** Call as a request starts; the returned function reports its failure. */
  const attempt = useCallback(() => {
    const opening = openingRef.current;
    setFailed(false);
    return (error: unknown) => {
      if (wasToasted(error)) return;
      if (opening && openingRef.current === opening) setFailed(true);
      else
        toast.error(toastText?.title ?? message, {
          id: toastId,
          description: toastText?.description,
        });
    };
  }, [message, toastId, toastText]);

  return {failed, trackOpen, attempt};
}
