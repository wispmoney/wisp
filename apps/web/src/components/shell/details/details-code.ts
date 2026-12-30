import {lazyCode} from '@/hooks/use-lazy-code';
import type {DetailsKind} from '@/utils/details-address';

export const DETAILS_PARTS = lazyCode(() => import('./details-parts'));

export const preloadDetails = async (kind: DetailsKind) => {
  const parts = await DETAILS_PARTS.load();
  await parts?.DETAILS_CONTENT[kind].load();
};
