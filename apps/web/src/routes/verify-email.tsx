import {createFileRoute, redirect} from '@tanstack/react-router';
import {AUTH_ERROR_COPY, AUTH_ERROR_MESSAGES, type Account} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {signUpPasswordFor} from '@/features/auth/api/open-sign-up';
import {VerifyEmailPage} from '@/features/auth/components/verify-email/verify-email-page';
import {searchParamsSchema} from '@/features/auth/types/email-verify.dto';
import {doesAnotherTabKnowPassword} from '@/features/auth/utils/sign-up-tabs';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {queryClient} from '@/query-client';

const signedInEmail = () => queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY)?.email;

export const Route = createFileRoute('/verify-email')({
  component: VerifyEmailIndex,
  validateSearch: searchParamsSchema,
  beforeLoad: ({context, search, cause}) => {
    const isLoggedIn = context.isAuthenticated && !context.isDemo;
    const confirmedWhileOpen = cause === 'stay' && search.email === signedInEmail();
    if (isLoggedIn && context.isEmailVerified && !confirmedWhileOpen) {
      notice(AUTH_ERROR_MESSAGES.email_already_verified, {id: 'email-already-verified'});
      throw redirect({to: '/'});
    }

    if (!isLoggedIn && !search.email) {
      notice.failure(AUTH_ERROR_COPY.invalid_token.title, {
        description: 'Log in to get a new one.',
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
