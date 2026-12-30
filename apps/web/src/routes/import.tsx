import {createFileRoute, redirect} from '@tanstack/react-router';

import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';

export const Route = createFileRoute('/import')({
  beforeLoad: ({context, location}) => {
    if (!context.isAuthenticated) throw redirect({to: '/login', search: {redirect: location.href}});
    handleAuthenticatedRedirect(context);
    throw redirect({to: '/add-data', search: {step: 'bank'}, replace: true});
  },
});
