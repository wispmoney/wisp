import {createFileRoute, redirect} from '@tanstack/react-router';

import {OFFICIAL_ADDRESSES_ID} from '@/features/support/constants';

/** Emails and the login page link here; the addresses live in Help. */
export const Route = createFileRoute('/official')({
  beforeLoad: () => {
    throw redirect({to: '/help', hash: OFFICIAL_ADDRESSES_ID});
  },
});
