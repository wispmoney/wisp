import {createFileRoute, redirect} from '@tanstack/react-router';

export const Route = createFileRoute('/bank-connections/')({
  beforeLoad: ({search}) => {
    throw redirect({to: '/accounts', search: search as never, replace: true});
  },
});
