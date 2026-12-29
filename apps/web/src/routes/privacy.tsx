import {createFileRoute} from '@tanstack/react-router';

import {PrivacyPage} from '@/features/support/components/privacy-page';
import {documentReady} from '@/features/support/utils/document-ready';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/privacy')({
  staticData: {screen: 'documents'},
  loader: documentReady,
  component: PrivacyPage,
  head: pageHead('Privacy notice'),
});
