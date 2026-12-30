import {createFileRoute} from '@tanstack/react-router';

import {HelpPage} from '@/features/support/components/help-page';
import {helpReady} from '@/features/support/utils/document-ready';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/help')({
  staticData: {screen: 'documents'},
  loader: helpReady,
  component: HelpPage,
  head: pageHead('Help'),
});
