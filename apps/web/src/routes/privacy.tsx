import {createFileRoute} from '@tanstack/react-router';

import {PrivacyPage} from '@/features/support/components/privacy-page';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/privacy')({
  component: PrivacyPage,
  head: pageHead('Privacy notice'),
});
