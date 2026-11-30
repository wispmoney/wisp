import {createFileRoute, redirect} from '@tanstack/react-router';

/** Old links and bookmarks still open this address. */
export const Route = createFileRoute('/settings/account/')({
  beforeLoad: () => {
    throw redirect({to: '/settings/profile', replace: true});
  },
});
