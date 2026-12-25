import {queryClient} from '@/query-client';
import {startFont} from '@/utils/start-font';
import {within} from '@/utils/within';

import {supportBannerQueryOptions} from '../api/use-support-banner';

const LIMIT_MS = 300;

const letters = () => Promise.all([startFont('Geist Variable'), startFont('Newsreader Variable')]);

export const documentReady = () => within(LIMIT_MS, letters());

export const helpReady = () =>
  within(LIMIT_MS, Promise.all([letters(), queryClient.prefetchQuery(supportBannerQueryOptions)]));
