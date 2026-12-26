import {zodResolver} from '@hookform/resolvers/zod';
import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {useState} from 'react';
import {useForm} from 'react-hook-form';

import {Button, InlineLink} from '@/components/core/button';
import {PasswordField} from '@/components/core/field';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepForm, StepLinks, StepNote, StepPhrase} from '@/components/core/step-form';
import {errorCode} from '@/utils/api';
import {REFUSED, refuseField} from '@/utils/reauth';
import type {SourceTagSearch} from '@/utils/source-tag';

import {useSignUp} from '../api/use-signup';
import {type SignUpDto, signUpDtoSchema} from '../types/signup.dto';
import {signUpFailure} from '../utils/access-failure';
import {emptyAsMissing} from '../utils/typed-value';
import {AccessPage} from './access-page';
import {EmailField} from './email-field';
import {useTypedEmail} from './use-typed-email';

const SIGN_UP_FAILED = "Couldn't create your account. Try again.";
const PAUSED: FormMessageContent = {kind: 'warning', text: AUTH_ERROR_MESSAGES.sign_up_paused};

export function SignUpPage({search}: {search: SourceTagSearch}) {
  const {ref} = search;
  const typedEmail = useTypedEmail();
  const {signUp, isPending} = useSignUp();
  const [message, setMessage] = useState<FormMessageContent | null>(null);
  const {
    register,
    handleSubmit,
    getValues,
    setError,
    formState: {errors},
  } = useForm<SignUpDto>({
    resolver: zodResolver(signUpDtoSchema),
    defaultValues: {email: typedEmail.typed},
  });
  const onTyped = () => setMessage(null);

  const onSubmit = (account: SignUpDto) => {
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
          {...register('email', {setValueAs: emptyAsMissing, onChange: onTyped})}
          problem={errors.email?.message}
          refused={errors.email?.type === REFUSED}
          busy={isPending}
          data-testid='signup-email-input'
        />
        <PasswordField
          {...register('password', {setValueAs: emptyAsMissing, onChange: onTyped})}
          label='Password'
          autoComplete='new-password'
          failure={{text: errors.password?.message}}
          busy={isPending}
        />
      </StepForm>
      <StepLinks
        above={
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
