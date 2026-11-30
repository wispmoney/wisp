import {createFileRoute, redirect} from '@tanstack/react-router';

/** An earlier address: its rows live in Profile, Notifications and Your data. */
export const Route = createFileRoute('/settings/account/')({
  beforeLoad: () => {
    throw redirect({to: '/settings/profile', replace: true});
  },
});
