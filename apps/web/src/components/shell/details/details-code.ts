import {lazyRouteComponent} from '@tanstack/react-router';

import type {DetailsKind} from '@/utils/details-address';

const loadParts = () => import('./details-parts');

export const DetailsSheet = lazyRouteComponent(loadParts, 'DetailsSheet');

export const loadDetailsCode = async (kind: DetailsKind) => {
  const {loadDetailsContent} = await loadParts();
  await Promise.all([DetailsSheet.preload?.(), loadDetailsContent(kind)]);
};
