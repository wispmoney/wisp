import {zodResolver} from '@hookform/resolvers/zod';
import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {type FormEvent, useId, useState} from 'react';
import {useForm} from 'react-hook-form';

import {Button, InlineLink, TextLink} from '@/components/core/button';
import {CodeField, PasswordField} from '@/components/core/field';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepForm, StepLinks} from '@/components/core/step-form';
import {errorCode} from '@/utils/api';
import {reauthFailure} from '@/utils/reauth';
import type {SourceTagSearch} from '@/utils/source-tag';

import {useLogIn} from '../api/use-login';
import {type LogInDto, logInDtoSchema} from '../types/login.dto';
import {accessFailure, asFailure} from '../utils/access-failure';
import {emptyAsMissing} from '../utils/typed-value';
import {AccessPage} from './access-page';
import {EmailField} from './email-field';
import {useTwoFactorStep} from './use-two-factor-step';
import {useTypedEmail} from './use-typed-email';

const LOG_IN_FAILED = "Couldn't log you in. Try again.";
const WRONG_PAIR = asFailure(AUTH_ERROR_MESSAGES.invalid_credentials);

type LogInPageProps = {search: {redirect?: string; email?: string} & SourceTagSearch};

export function LogInPage({search}: LogInPageProps) {
  const {redirect, email, ref} = search;
  const typedEmail = useTypedEmail();
  const messageId = useId();
  const codeStep = useTwoFactorStep();
  const {logIn, isPending} = useLogIn({redirectTo: redirect, onAccepted: codeStep.finish});
  const [failure, setFailure] = useState<FormMessageContent | null>(null);
  const [code, setCode] = useState('');
  const [codeProblem, setCodeProblem] = useState<string>();
  const {
    register,
    handleSubmit,
    getValues,
    formState: {errors},
  } = useForm<LogInDto>({
    resolver: zodResolver(logInDtoSchema),
    defaultValues: {email: typedEmail.typed ?? email},
  });
  const [isWrongPair, setWrongPair] = useState(false);

  const onTyped = () => {
    setFailure(null);
    codeStep.forget();
    setWrongPair(false);
  };

  const refusePair = () => {
    setFailure(WRONG_PAIR);
    setWrongPair(true);
  };

  const sendPair = (pair: LogInDto) => {
    setFailure(null);
    setWrongPair(false);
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

  const keepEmail = () => typedEmail.keep(getValues('email'));

  const submit = (
    <Button type='submit' busy={isPending} busyLabel='Logging in…' data-testid='login-submit'>
      Log in
    </Button>
  );

  if (codeStep.shown)
    return (
      <AccessPage
        title='Enter your code'
        intro='Two-factor authentication is on for this account.'
        onBack={codeStep.back}
        onHelp={keepEmail}
      >
        <StepForm onSubmit={sendCode} message={failure} action={submit}>
          <CodeField
            label='Code from your authenticator app'
            value={code}
            onValueChange={(value) => {
              setCode(value);
              setCodeProblem(undefined);
              setFailure(null);
            }}
            failure={{text: codeProblem}}
            refused={codeProblem !== undefined}
            busy={isPending}
            offersBackupCode
            autoFocus
          />
        </StepForm>
      </AccessPage>
    );

  return (
    <AccessPage title='Log in to Wisp' hasRibbon onHelp={keepEmail}>
      <StepForm
        onSubmit={handleSubmit(sendPair)}
        message={failure}
        messageId={messageId}
        action={submit}
      >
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
          failure={{text: errors.password?.message}}
          {...(isWrongPair && {'aria-invalid': true, 'aria-describedby': messageId})}
          refused={isWrongPair}
          busy={isPending}
        />
      </StepForm>
      <StepLinks>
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
      </StepLinks>
    </AccessPage>
  );
}
