import {zodResolver} from '@hookform/resolvers/zod';
import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {useState} from 'react';
import {useForm} from 'react-hook-form';

import {Button, InlineLink} from '@/components/core/button';
import {PasswordField} from '@/components/core/field';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {errorCode} from '@/utils/api';
import {REFUSED, refuseField} from '@/utils/reauth';
import type {SourceTagSearch} from '@/utils/source-tag';

import {useSignUp} from '../api/use-signup';
import {type SignUpDto, signUpDtoSchema} from '../types/signup.dto';
import {accessFailureRoom, signUpFailure} from '../utils/access-failure';
import {PASSWORD_PROBLEMS} from '../utils/password-problems';
import {emptyAsMissing} from '../utils/typed-value';
import {AccessLinks, AccessPage} from './access-page';
import {EmailField} from './email-field';

const SIGN_UP_FAILED = "Couldn't create your account. Try again.";
const PAUSED: FormMessageContent = {kind: 'warning', text: AUTH_ERROR_MESSAGES.sign_up_paused};
const SIGN_UP_ROOM = [...accessFailureRoom(SIGN_UP_FAILED), PAUSED];

export function SignUpPage({search}: {search: SourceTagSearch}) {
  const {ref} = search;
  const {signUp, isPending} = useSignUp();
  const [message, setMessage] = useState<FormMessageContent | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: {errors},
  } = useForm<SignUpDto>({resolver: zodResolver(signUpDtoSchema)});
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
    <AccessPage title='Create your Wisp account'>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className='flex flex-col gap-5'>
          <EmailField
            {...register('email', {setValueAs: emptyAsMissing, onChange: onTyped})}
            problem={errors.email?.message}
            otherProblems={[AUTH_ERROR_MESSAGES.disposable_email]}
            refused={errors.email?.type === REFUSED}
            busy={isPending}
            data-testid='signup-email-input'
          />
          <PasswordField
            {...register('password', {setValueAs: emptyAsMissing, onChange: onTyped})}
            label='Password'
            autoComplete='new-password'
            failure={{text: errors.password?.message, room: PASSWORD_PROBLEMS}}
            busy={isPending}
          />
        </div>
        <FormMessage message={message} room={SIGN_UP_ROOM} />
        <Button
          type='submit'
          busy={isPending}
          busyLabel='Creating account…'
          data-testid='signup-submit'
        >
          Create account
        </Button>
      </form>
      <AccessLinks>
        <p>
          By signing up, you agree to the <InlineLink to='/terms'>Terms</InlineLink> and have read
          the <InlineLink to='/privacy'>Privacy notice</InlineLink>.
        </p>
        <p>
          Already have an account?{' '}
          <InlineLink to='/login' search={ref === undefined ? {} : {ref}} data-testid='login-link'>
            Log in
          </InlineLink>
        </p>
      </AccessLinks>
    </AccessPage>
  );
}
