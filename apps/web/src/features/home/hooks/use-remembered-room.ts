import {useRef} from 'react';

import {useMeasured} from '@/components/core/use-measured';

import {type SectionCounts, rememberSectionCounts, roomOf} from '../utils/section-counts';

export function useRememberedRoom<Part extends HTMLElement>(
  room: Extract<keyof SectionCounts, `${string}Room`>,
  isRemembered: boolean,
) {
  const part = useRef<Part>(null);
  useMeasured(
    part,
    isRemembered ? room : null,
    () => [],
    (element) => rememberSectionCounts({[room]: roomOf(element)}),
  );
  return part;
}
