import {createFileRoute, redirect} from '@tanstack/react-router';

import {notice} from '@/components/core/notice';
import {VerifyEmailChangePage} from '@/features/auth/components/verify-email/verify-email-change-page';
import {tokenSearchParamsSchema} from '@/features/auth/types/token.dto';

export const Route = createFileRoute('/verify-email-change')({
  component: VerifyEmailChangeIndex,
  validateSearch: tokenSearchParamsSchema,
  beforeLoad: ({context, search, location}) => {
    const hasValidParams = !!(search.token && search.email);
    if (!hasValidParams) {
      notice.failure('This verification link is invalid.', {id: 'invalid-verification-link'});
      throw redirect({to: '/'});
    }

    if (!context.isAuthenticated) {
      notice('Log in to finish changing your email.', {id: 'email-change-login-required'});
      throw redirect({to: '/login', search: {redirect: location.href}});
    }
  },
});

function VerifyEmailChangeIndex() {
  return <VerifyEmailChangePage search={Route.useSearch()} />;
}
