import {Link, createFileRoute} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';
import {z} from 'zod';

import {Button} from '@/components/ui/button';
import {AuthLayout} from '@/features/auth/components/auth-layout';
import {FadeSwitch} from '@/features/auth/components/fade-switch';
import {SignUpForm} from '@/features/auth/components/signup-form';
import {sourceTagSearch} from '@/features/auth/types/source-tag';
import {handleUnauthenticatedRedirect} from '@/utils/handle-redirect';

export const Route = createFileRoute('/signup')({
  component: SignUp,
  validateSearch: zodValidator(z.object(sourceTagSearch)),
  beforeLoad: ({context}) => {
    handleUnauthenticatedRedirect(context);
  },
});

function SignUp() {
  const {ref} = Route.useSearch();
  return (
    <AuthLayout title='Create your Wisp account' officialLink>
      <FadeSwitch
        viewKey='initial-signup-options'
        wrapperClassName='relative flex flex-col space-y-3'
        layout
        className='flex w-full flex-col'
      >
        <SignUpForm />
        <p className='px-2 pt-2 text-center text-body-small leading-5 text-muted-foreground'>
          By signing up, you agree to the{' '}
          <Button variant='link' asChild className='h-fit px-0 py-0'>
            <a href='/terms' className='text-foreground'>
              Terms
            </a>
          </Button>{' '}
          and have read the{' '}
          <Button variant='link' asChild className='h-fit px-0 py-0'>
            <a href='/privacy' className='text-foreground'>
              Privacy notice
            </a>
          </Button>
          .
        </p>
        <p className='pt-1 text-center text-body-small text-muted-foreground'>
          Already have an account?{' '}
          <Button variant='link' asChild className='h-fit px-1 py-0'>
            <Link
              to='/login'
              search={ref === undefined ? {} : {ref}}
              className='text-foreground'
              data-testid='login-link'
            >
              Log in
            </Link>
          </Button>
        </p>
      </FadeSwitch>
    </AuthLayout>
  );
}
