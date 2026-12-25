import {createFileRoute} from '@tanstack/react-router';

import {TermsPage} from '@/features/support/components/terms-page';
import {documentReady} from '@/features/support/utils/document-ready';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/terms')({
  loader: documentReady,
  component: TermsPage,
  head: pageHead('Terms'),
});
