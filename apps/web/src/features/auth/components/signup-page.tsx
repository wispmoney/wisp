import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {useState} from 'react';

import {Button, InlineLink} from '@/components/core/button';
import {PasswordField} from '@/components/core/field';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepForm, StepLinks, StepNote, StepPhrase} from '@/components/core/step-form';
import {errorCode} from '@/utils/api';
import {REFUSED, refuseField} from '@/utils/reauth';
import type {SourceTagSearch} from '@/utils/source-tag';

import {useSignUp} from '../api/use-signup';
import {useAccessForm} from '../hooks/use-access-form';
import {useTypedEmail} from '../hooks/use-typed-email';
import {type Credentials, credentialsSchema} from '../types/credentials.dto';
import {signUpFailure} from '../utils/access-failure';
import {AccessPage} from './access-page';
import {EmailField} from './email-field';

const SIGN_UP_FAILED = "Couldn't create your account. Try again.";
const PAUSED: FormMessageContent = {kind: 'warning', text: AUTH_ERROR_MESSAGES.sign_up_paused};

export function SignUpPage({search}: {search: SourceTagSearch}) {
  const {ref} = search;
  const typedEmail = useTypedEmail();
  const {signUp, isPending} = useSignUp();
  const [message, setMessage] = useState<FormMessageContent | null>(null);
  const {
    field,
    handleSubmit,
    getValues,
    setError,
    formState: {errors},
  } = useAccessForm(credentialsSchema, {
    defaultValues: {email: typedEmail.typed},
    onTyped: () => setMessage(null),
  });

  const onSubmit = (account: Credentials) => {
    setMessage(null);
    signUp(account, {
      onError: (error) => {
        const refusal = errorCode(error, ['disposable_email', 'sign_up_paused']);
        if (refusal === 'disposable_email')
          refuseField({setError}, 'email', AUTH_ERROR_MESSAGES.disposable_email);
        else if (refusal === 'sign_up_paused') setMessage(PAUSED);
        else setMessage(signUpFailure(error, SIGN_UP_FAILED));
      },
    });
  };

  return (
    <AccessPage
      title='Create your account'
      hasRibbon
      onHelp={() => typedEmail.keep(getValues('email'))}
    >
      <StepForm
        onSubmit={handleSubmit(onSubmit)}
        message={message}
        action={
          <Button
            type='submit'
            busy={isPending}
            busyLabel='Creating account…'
            data-testid='signup-submit'
          >
            Create account
          </Button>
        }
      >
        <EmailField
          {...field('email')}
          problem={errors.email?.message}
          refused={errors.email?.type === REFUSED}
          busy={isPending}
          data-testid='signup-email-input'
        />
        <PasswordField
          {...field('password')}
          label='Password'
          autoComplete='new-password'
          failure={{text: errors.password?.message}}
          busy={isPending}
        />
      </StepForm>
      <StepLinks
        note={
          <StepNote>
            <StepPhrase>
              By signing up, you agree to the <InlineLink to='/terms'>Terms</InlineLink>
            </StepPhrase>{' '}
            <StepPhrase>
              and have read the <InlineLink to='/privacy'>Privacy notice</InlineLink>.
            </StepPhrase>
          </StepNote>
        }
      >
        <p>
          Already have an account?{' '}
          <InlineLink to='/login' search={ref === undefined ? {} : {ref}} data-testid='login-link'>
            Log in
          </InlineLink>
        </p>
      </StepLinks>
    </AccessPage>
  );
}
