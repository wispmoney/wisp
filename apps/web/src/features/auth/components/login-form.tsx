import {zodResolver} from '@hookform/resolvers/zod';
import {Link} from '@tanstack/react-router';
import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {Loader} from 'lucide-react';
import {useEffect, useState} from 'react';
import {useForm} from 'react-hook-form';

import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {Input} from '@/components/ui/input';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {errorCode} from '@/utils/api';
import {reauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {useLogIn} from '../api/use-login';
import {LogInDto, logInDtoSchema} from '../types/login.dto';

type LogInFormProps = {
  redirectTo?: string;
  defaultEmail?: string;
};

export function LogInForm({redirectTo, defaultEmail}: LogInFormProps) {
  const [hasUnauthorizedError, setHasUnauthorizedError] = useState<boolean>(false);
  const [asksForCode, setAsksForCode] = useState(false);

  const {logIn, isPending} = useLogIn(redirectTo);

  const form = useForm<LogInDto>({
    resolver: zodResolver(logInDtoSchema),
    mode: 'onSubmit',
    defaultValues: {email: defaultEmail},
  });

  useEffect(() => {
    const subscription = form.watch((_, {name}) => {
      if ((name === 'email' || name === 'password') && hasUnauthorizedError) {
        form.clearErrors('email');
        form.clearErrors('password');
        setHasUnauthorizedError(false);
      }
    });
    return () => subscription.unsubscribe();
  }, [form, hasUnauthorizedError]);

  function onSubmit(formData: LogInDto) {
    if (hasUnauthorizedError) {
      setHasUnauthorizedError(false);
    }

    const {twoFactorCode, ...credentials} = formData;
    logIn(
      {...credentials, ...(asksForCode && twoFactorCodeOrNothing(twoFactorCode))},
      {
        onError: (error) => {
          const twoFactorFailure = reauthFailure(error);
          if (twoFactorFailure?.field === 'twoFactorCode') {
            if (asksForCode) {
              form.setError(
                'twoFactorCode',
                {message: twoFactorFailure.message},
                {shouldFocus: true},
              );
            }
            setAsksForCode(true);
            return;
          }
          const refusal = errorCode(error, ['invalid_credentials']);
          if (refusal) {
            form.setError('email', {message: ''});
            form.setError('password', {message: AUTH_ERROR_MESSAGES[refusal]});
            setHasUnauthorizedError(true);
          }
        },
      },
    );
  }

  const backToPassword = () => {
    setAsksForCode(false);
    form.resetField('twoFactorCode');
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <div className='grid gap-3'>
          {asksForCode ? (
            <>
              <p className='text-body-small text-muted-foreground'>
                Two-factor authentication is on for this account.
              </p>
              <TwoFactorCodeField<LogInDto>
                control={form.control}
                name='twoFactorCode'
                id='two-factor-code'
                disabled={isPending}
                autoFocus
              />
            </>
          ) : (
            <>
              <FormField
                control={form.control}
                name='email'
                render={({field}) => (
                  <FormItem>
                    <FormLabel htmlFor='email'>Email</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        value={field.value ?? ''}
                        id='email'
                        placeholder='example@domain.com'
                        type='email'
                        autoCapitalize='none'
                        autoComplete='email'
                        autoCorrect='off'
                        disabled={isPending}
                        data-testid='login-email-input'
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='password'
                render={({field, fieldState}) => (
                  <FormItem>
                    <div className='flex items-center justify-between'>
                      <FormLabel htmlFor='password'>Password</FormLabel>
                      <Button variant='link' asChild className='h-fit p-0 pl-1'>
                        <Link to='/reset-password' data-testid='forgot-password-link'>
                          Forgot your password?
                        </Link>
                      </Button>
                    </div>
                    <FormControl>
                      <PasswordInputField<LogInDto, 'password'>
                        field={field}
                        fieldState={fieldState}
                        id='password'
                        autoComplete='current-password'
                        disabled={isPending}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </>
          )}
          <Button type='submit' disabled={isPending} className='mt-1' data-testid='login-submit'>
            {isPending ? (
              <>
                <span>Logging in…</span>
                <Loader className='h-4 w-4 animate-slow-spin' />
              </>
            ) : (
              <span>Log in</span>
            )}
          </Button>
          {asksForCode && (
            <Button
              type='button'
              variant='ghost'
              onClick={backToPassword}
              disabled={isPending}
              data-testid='login-back-to-password'
            >
              Back
            </Button>
          )}
        </div>
      </form>
    </Form>
  );
}
