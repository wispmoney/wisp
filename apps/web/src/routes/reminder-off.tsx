import {createFileRoute} from '@tanstack/react-router';

import {ReminderOffPage} from '@/features/auth/components/reminder-off-page';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/reminder-off')({
  component: ReminderOffPage,
  head: pageHead('Import reminder'),
});
