import {createFileRoute, redirect} from '@tanstack/react-router';

/** Links to an account open it in the panel beside Accounts. */
export const Route = createFileRoute('/accounts/$accountId')({
  beforeLoad: ({params}) => {
    throw redirect({to: '/accounts', search: {accountId: params.accountId}, replace: true});
  },
});
