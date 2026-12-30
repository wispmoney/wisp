import {useRouter} from '@tanstack/react-router';
import {useCallback} from 'react';

import {rememberPlaces} from '../utils/remember-places';
import {sectionPlace} from '../utils/section-place';

export function useKeptPlace(contents: string) {
  const router = useRouter();
  return useCallback(
    (page: HTMLElement | null) => {
      const content = page?.querySelector('article');
      if (!page || !content) return;
      const place = sectionPlace(content);
      const stopRemembering = rememberPlaces(router, page, place, contents);
      return () => {
        stopRemembering();
        place.stop();
      };
    },
    [router, contents],
  );
}
