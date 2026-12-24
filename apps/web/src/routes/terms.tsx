import {createFileRoute} from '@tanstack/react-router';

import {TermsPage} from '@/features/support/components/terms-page';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/terms')({
  component: TermsPage,
  head: pageHead('Terms'),
});
