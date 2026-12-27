import {createFileRoute, redirect} from '@tanstack/react-router';

import {isWide} from '@/hooks/use-is-wide';

export const Route = createFileRoute('/settings/')({
  beforeLoad: () => {
    if (isWide()) throw redirect({to: '/settings/profile', state: true, replace: true});
  },
});
