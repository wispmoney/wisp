import {createFileRoute} from '@tanstack/react-router';

import {HelpPage} from '@/features/support/components/help-page';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/help')({
  component: HelpPage,
  head: pageHead('Help'),
});
