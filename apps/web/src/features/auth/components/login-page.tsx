import {zodResolver} from '@hookform/resolvers/zod';
import {useRouter} from '@tanstack/react-router';
import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {type FormEvent, useState} from 'react';
import {useForm} from 'react-hook-form';

import {Button, InlineLink, TextLink} from '@/components/core/button';
import {CodeField, PasswordField} from '@/components/core/field';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {errorCode} from '@/utils/api';
import {REFUSED, reauthFailure, refuseField} from '@/utils/reauth';
import type {SourceTagSearch} from '@/utils/source-tag';

import {useLogIn} from '../api/use-login';
import {type LogInDto, logInDtoSchema} from '../types/login.dto';
import {accessFailure, accessFailureRoom} from '../utils/access-failure';
import {PASSWORD_PROBLEMS} from '../utils/password-problems';
import {emptyAsMissing} from '../utils/typed-value';
import {AccessLinks, AccessPage} from './access-page';
import {EmailField} from './email-field';
import {useTwoFactorStep} from './use-two-factor-step';

declare module '@tanstack/react-router' {
  interface HistoryState {
    logInEmail?: string;
  }
}

const LOG_IN_FAILED = "Couldn't log you in. Try again.";
const LOG_IN_ROOM = accessFailureRoom(LOG_IN_FAILED);
const WRONG_PAIR = AUTH_ERROR_MESSAGES.invalid_credentials;
const CODE_PROBLEMS = [
  AUTH_ERROR_MESSAGES.two_factor_invalid,
  AUTH_ERROR_MESSAGES.two_factor_required,
] as const;

type LogInPageProps = {search: {redirect?: string; email?: string} & SourceTagSearch};

export function LogInPage({search}: LogInPageProps) {
  const {redirect, email, ref} = search;
  const router = useRouter();
  const codeStep = useTwoFactorStep();
  const {logIn, isPending} = useLogIn({redirectTo: redirect, onAccepted: codeStep.finish});
  const [failure, setFailure] = useState<FormMessageContent | null>(null);
  const [code, setCode] = useState('');
  const [codeProblem, setCodeProblem] = useState<string>();
  const {
    register,
    handleSubmit,
    getValues,
    clearErrors,
    setError,
    formState: {errors},
  } = useForm<LogInDto>({
    resolver: zodResolver(logInDtoSchema),
    defaultValues: {email: router.history.location.state.logInEmail ?? email},
  });
  const isWrongPair = errors.password?.type === REFUSED;

  const onTyped = () => {
    setFailure(null);
    codeStep.forget();
    if (isWrongPair) clearErrors('password');
  };

  const refusePair = () => refuseField({setError}, 'password', WRONG_PAIR);

  const sendPair = (pair: LogInDto) => {
    setFailure(null);
    logIn(pair, {
      onError: (error) => {
        if (reauthFailure(error)) {
          setCode('');
          setCodeProblem(undefined);
          codeStep.open();
        } else if (errorCode(error, ['invalid_credentials'])) refusePair();
        else setFailure(accessFailure(error, LOG_IN_FAILED));
      },
    });
  };

  const sendCode = (event: FormEvent) => {
    event.preventDefault();
    if (isPending) return;
    setFailure(null);
    setCodeProblem(undefined);
    logIn(
      {...getValues(), ...(code && {twoFactorCode: code})},
      {
        onError: (error) => {
          if (!codeStep.isOpen()) return;
          const refusal = reauthFailure(error);
          if (refusal) setCodeProblem(refusal.message);
          else if (errorCode(error, ['invalid_credentials'])) {
            refusePair();
            codeStep.back();
          } else setFailure(accessFailure(error, LOG_IN_FAILED));
        },
      },
    );
  };

  const keepEmail = () => {
    const {href, state} = router.history.location;
    router.history.replace(href, {...state, logInEmail: getValues('email')});
    router.history.flush();
  };

  const submit = (
    <>
      <FormMessage message={failure} room={LOG_IN_ROOM} />
      <Button type='submit' busy={isPending} busyLabel='Logging in…' data-testid='login-submit'>
        Log in
      </Button>
    </>
  );

  if (codeStep.shown)
    return (
      <AccessPage
        title='Enter your code'
        intro={<p>Two-factor authentication is on for this account.</p>}
        onBack={codeStep.back}
      >
        <form onSubmit={sendCode} noValidate>
          <CodeField
            label='Code from your authenticator app'
            value={code}
            onValueChange={(value) => {
              setCode(value);
              setCodeProblem(undefined);
              setFailure(null);
            }}
            failure={{text: codeProblem, room: CODE_PROBLEMS}}
            refused={codeProblem !== undefined}
            busy={isPending}
            offersBackupCode
            autoFocus
          />
          {submit}
        </form>
      </AccessPage>
    );

  return (
    <AccessPage title='Log in to Wisp'>
      <form onSubmit={handleSubmit(sendPair)} noValidate>
        <div className='flex flex-col gap-5'>
          <EmailField
            {...register('email', {setValueAs: emptyAsMissing, onChange: onTyped})}
            problem={errors.email?.message}
            aria-invalid={errors.email !== undefined || isWrongPair || undefined}
            busy={isPending}
            data-testid='login-email-input'
          />
          <PasswordField
            {...register('password', {setValueAs: emptyAsMissing, onChange: onTyped})}
            label='Password'
            labelAction={
              <TextLink to='/reset-password' data-testid='forgot-password-link'>
                Forgot your password?
              </TextLink>
            }
            autoComplete='current-password'
            failure={{text: errors.password?.message, room: [WRONG_PAIR, ...PASSWORD_PROBLEMS]}}
            refused={isWrongPair}
            busy={isPending}
          />
        </div>
        {submit}
      </form>
      <AccessLinks>
        <p>
          Don&apos;t have an account?{' '}
          <InlineLink
            to='/signup'
            search={ref === undefined ? {} : {ref}}
            data-testid='signup-link'
          >
            Sign up
          </InlineLink>
        </p>
        <TextLink to='/help' onClick={keepEmail}>
          Help
        </TextLink>
      </AccessLinks>
    </AccessPage>
  );
}
