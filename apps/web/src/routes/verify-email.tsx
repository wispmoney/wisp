import {createFileRoute, redirect} from '@tanstack/react-router';
import type {Account} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {VerifyEmailPage} from '@/features/auth/components/verify-email/verify-email-page';
import {searchParamsSchema} from '@/features/auth/types/email-verify.dto';
import {signUpPasswordFor} from '@/features/auth/utils/sign-up-password';
import {doesAnotherTabKnowPassword} from '@/features/auth/utils/sign-up-tabs';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {queryClient} from '@/query-client';

const signedInEmail = () => queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY)?.email;

export const Route = createFileRoute('/verify-email')({
  component: VerifyEmailIndex,
  validateSearch: searchParamsSchema,
  beforeLoad: ({context, search, cause}) => {
    const confirmedWhileOpen = cause === 'stay' && search.email === signedInEmail();
    if (context.isAuthenticated && context.isEmailVerified && !confirmedWhileOpen) {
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
  loaderDeps: ({search: {email, code}}) => ({email, code}),
  loader: async ({deps: {email, code}}) => ({
    asksOtherTab:
      !!email &&
      !!code &&
      signUpPasswordFor(email) === undefined &&
      (await doesAnotherTabKnowPassword(email)),
  }),
});

function VerifyEmailIndex() {
  const search = Route.useSearch();
  return (
    <VerifyEmailPage
      key={`${search.email}-${search.code}`}
      search={search}
      asksOtherTab={Route.useLoaderData().asksOtherTab}
    />
  );
}
