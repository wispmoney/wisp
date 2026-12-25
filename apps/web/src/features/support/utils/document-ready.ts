import {queryClient} from '@/query-client';
import {beforeShowing, startFont} from '@/utils/start-font';

import {supportBannerQueryOptions} from '../api/use-support-banner';

const letters = () => Promise.all([startFont('Geist Variable'), startFont('Newsreader Variable')]);

export const documentReady = () => beforeShowing(letters());

export const helpReady = () =>
  beforeShowing(Promise.all([letters(), queryClient.prefetchQuery(supportBannerQueryOptions)]));
