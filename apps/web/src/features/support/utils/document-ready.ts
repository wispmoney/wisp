import {queryClient} from '@/query-client';
import {startFont, withinPageWait} from '@/utils/start-font';

import {supportBannerQueryOptions} from '../api/use-support-banner';

const letters = () => Promise.all([startFont('Geist Variable'), startFont('Newsreader Variable')]);

export const documentReady = () => withinPageWait(letters());

export const helpReady = () =>
  withinPageWait(Promise.all([letters(), queryClient.prefetchQuery(supportBannerQueryOptions)]));
