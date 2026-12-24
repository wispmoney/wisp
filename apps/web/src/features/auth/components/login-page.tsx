import {Link} from '@tanstack/react-router';

import {Button} from '@/components/ui/button';
import type {SourceTagSearch} from '@/utils/source-tag';

import {AuthLayout} from './auth-layout';
import {FadeSwitch} from './fade-switch';
import {LogInForm} from './login-form';

type LogInPageProps = {search: {redirect?: string; email?: string} & SourceTagSearch};

export function LogInPage({search}: LogInPageProps) {
  const {redirect, email, ref} = search;

  return (
    <AuthLayout title='Log in to Wisp'>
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
