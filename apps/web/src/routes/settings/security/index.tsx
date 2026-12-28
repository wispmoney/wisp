import {createFileRoute, redirect} from '@tanstack/react-router';

export const Route = createFileRoute('/settings/security/')({
  beforeLoad: () => {
    throw redirect({to: '/settings/login', search: true, state: true, replace: true});
  },
});
