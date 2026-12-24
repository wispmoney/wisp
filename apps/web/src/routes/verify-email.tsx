import {createFileRoute, redirect} from '@tanstack/react-router';

import {notice} from '@/components/core/notice';
import {VerifyEmailPage} from '@/features/auth/components/verify-email/verify-email-page';
import {searchParamsSchema} from '@/features/auth/types/email-verify.dto';

export const Route = createFileRoute('/verify-email')({
  component: VerifyEmailIndex,
  validateSearch: searchParamsSchema,
  beforeLoad: ({context, search}) => {
    if (context.isAuthenticated && context.isEmailVerified) {
      notice('Your email has already been verified.', {id: 'email-already-verified'});
      throw redirect({to: '/'});
    }

    if (!context.isAuthenticated && !search.email) {
      notice.failure('Invalid verification link', {
        description: 'Log in to request a new link.',
        id: 'invalid-verification-link',
      });
      throw redirect({to: '/login'});
    }
  },
});

function VerifyEmailIndex() {
  return <VerifyEmailPage search={Route.useSearch()} />;
}
