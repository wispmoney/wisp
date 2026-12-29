import {createFileRoute, redirect} from '@tanstack/react-router';

import {FIRST_SECTION} from '@/features/settings/sections';
import {isWide} from '@/hooks/use-is-wide';

export const Route = createFileRoute('/settings/')({
  beforeLoad: () => {
    if (isWide()) throw redirect({to: FIRST_SECTION, state: true, replace: true});
  },
});
