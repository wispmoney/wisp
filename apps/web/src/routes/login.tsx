import {Link, createFileRoute} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';
import {z} from 'zod';

import {Button} from '@/components/ui/button';
import {AuthLayout} from '@/features/auth/components/auth-layout';
import {FadeSwitch} from '@/features/auth/components/fade-switch';
import {LogInForm} from '@/features/auth/components/login-form';
import {sourceTagSearch} from '@/features/auth/types/source-tag';
import {handleUnauthenticatedRedirect} from '@/utils/handle-redirect';

const searchParamsSchema = z.object({
  showVerifyMessage: z.boolean().optional(),
  email: z.string().email().optional().catch(undefined),
  // Same-origin path to resume after login; protocol-relative and backslash tricks are dropped.
  redirect: z
    .string()
    .regex(/^\/(?![/\\])/)
    .optional()
    .catch(undefined),
  ...sourceTagSearch,
});

export const Route = createFileRoute('/login')({
  component: LogIn,
  validateSearch: zodValidator(searchParamsSchema),
  beforeLoad: ({context}) => {
    handleUnauthenticatedRedirect(context);
  },
});

function LogIn() {
  const {redirect, email, ref} = Route.useSearch();

  return (
    <AuthLayout title='Log in to Wisp' officialLink>
      <FadeSwitch
        viewKey='initial-options'
        wrapperClassName='relative flex flex-col space-y-3'
        layout
        className='flex w-full flex-col'
      >
        <LogInForm redirectTo={redirect} defaultEmail={email} />
        <p className='pt-3 text-center text-body-small text-muted-foreground'>
          Don&apos;t have an account?{' '}
          <Button variant='link' asChild className='h-fit px-1 py-0'>
            <Link
              to='/signup'
              search={ref === undefined ? {} : {ref}}
              className='text-foreground'
              data-testid='signup-link'
            >
              Sign up
            </Link>
          </Button>
        </p>
      </FadeSwitch>
    </AuthLayout>
  );
}
