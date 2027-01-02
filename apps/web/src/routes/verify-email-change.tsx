import {createFileRoute, redirect} from '@tanstack/react-router';
import {AUTH_ERROR_COPY} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {VerifyEmailChangePage} from '@/features/auth/components/verify-email/verify-email-change-page';
import {tokenSearchParamsSchema} from '@/features/auth/types/token.dto';

export const Route = createFileRoute('/verify-email-change')({
  component: VerifyEmailChangeIndex,
  validateSearch: tokenSearchParamsSchema,
  beforeLoad: ({context, search, location}) => {
    const hasValidParams = !!(search.token && search.email);
    if (!hasValidParams) {
      const {title, description} = AUTH_ERROR_COPY.email_change_link_invalid;
      notice.failure(title, {
        description,
        id: 'invalid-verification-link',
      });
      throw redirect({to: '/'});
    }

    if (!context.isAuthenticated || context.isDemo) {
      notice('Log in to finish changing your email.', {id: 'email-change-login-required'});
      throw redirect({to: '/login', search: {redirect: location.href}});
    }
  },
});

function VerifyEmailChangeIndex() {
  return <VerifyEmailChangePage search={Route.useSearch()} />;
}
