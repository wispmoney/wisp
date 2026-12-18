import {createFileRoute, redirect} from '@tanstack/react-router';

export const Route = createFileRoute('/bank-transactions/')({
  beforeLoad: ({search}) => {
    throw redirect({to: '/transactions', search: search as never, replace: true});
  },
});
