import {Link} from '@tanstack/react-router';

import {Button} from '@/components/ui/button';
import type {SourceTagSearch} from '@/utils/source-tag';

import {AuthLayout} from './auth-layout';
import {FadeSwitch} from './fade-switch';
import {SignUpForm} from './signup-form';

export function SignUpPage({search}: {search: SourceTagSearch}) {
  const {ref} = search;
  return (
    <AuthLayout title='Create your Wisp account'>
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
