import {createFileRoute, redirect} from '@tanstack/react-router';

/** Emails, push alerts and saved bookmarks still open this address, with their query. */
export const Route = createFileRoute('/bank-connections/')({
  beforeLoad: ({search}) => {
    throw redirect({to: '/accounts', search: search as never, replace: true});
  },
});
