import {createFileRoute} from '@tanstack/react-router';

import {TagSettings} from '@/features/settings/components/tag-settings';

export const Route = createFileRoute('/settings/tags/')({
  component: TagSettings,
});
