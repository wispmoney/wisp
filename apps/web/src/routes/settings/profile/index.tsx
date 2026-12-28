import {createFileRoute, redirect} from '@tanstack/react-router';

import {FIRST_SECTION} from '@/features/settings/sections';
import {homeOfForm} from '@/features/settings/utils/settings-search';

export const Route = createFileRoute('/settings/profile/')({
  beforeLoad: ({search}) => {
    throw redirect({
      to: homeOfForm(search.form) ?? FIRST_SECTION,
      search: true,
      state: true,
      replace: true,
    });
  },
});
