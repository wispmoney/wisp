import {zodResolver} from '@hookform/resolvers/zod';
import {AUTH_ERROR_COPY, AUTH_ERROR_MESSAGES, type Account} from '@wisp/contracts';
import {useState} from 'react';
import {useForm} from 'react-hook-form';

import {Button, ButtonLink, TextLink} from '@/components/core/button';
import {PasswordField} from '@/components/core/field';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {errorCode} from '@/utils/api';
import {REFUSED, refuseField} from '@/utils/reauth';

import {usePasswordResetVerify} from '../../api/use-password-reset-verify';
import {
  type PasswordResetVerifyDto,
  passwordResetVerifyDtoSchema,
} from '../../types/password-reset-verify.dto';
import {accessFailure, accessFailureRoom} from '../../utils/access-failure';
import {PASSWORD_PROBLEMS} from '../../utils/password-problems';
import {emptyAsMissing} from '../../utils/typed-value';
import {AccessLinks, AccessPage, Address} from '../access-page';
import {AccountForPasswordManager} from '../account-for-password-manager';

const RESET_FAILED = "Couldn't reset your password. Try again.";
const RESET_ROOM = accessFailureRoom(RESET_FAILED);

type ResetPasswordVerifyProps = {
  token: string;
  email: Account['email'];
};

export function ResetPasswordVerify({token, email}: ResetPasswordVerifyProps) {
  const {verifyPasswordReset, isPending, isSuccess, error} = usePasswordResetVerify();
  const [failure, setFailure] = useState<FormMessageContent | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: {errors},
  } = useForm<PasswordResetVerifyDto>({
    resolver: zodResolver(passwordResetVerifyDtoSchema),
    defaultValues: {token},
  });

  const onSubmit = (reset: PasswordResetVerifyDto) => {
    setFailure(null);
    verifyPasswordReset(reset, {
      onError: (refused) => {
        const refusal = errorCode(refused, ['invalid_token', 'password_unchanged']);
        if (refusal === 'password_unchanged')
          refuseField({setError}, 'newPassword', AUTH_ERROR_MESSAGES[refusal]);
        else if (!refusal) setFailure(accessFailure(refused, RESET_FAILED, {repeatable: false}));
      },
    });
  };

  if (isSuccess)
    return (
      <AccessPage
        title='Password reset successful'
        intro={
          <p>
            Every device was logged out, and your access tokens no longer work. Log in with your new
            password.
          </p>
        }
      >
        <ButtonLink to='/login' data-testid='return-to-login-link'>
          Go to log in
        </ButtonLink>
      </AccessPage>
    );

  if (errorCode(error, ['invalid_token']))
    return (
      <AccessPage
        title={AUTH_ERROR_COPY.invalid_token.title}
        intro={<p>{AUTH_ERROR_COPY.invalid_token.description}</p>}
      >
        <ButtonLink to='/reset-password' data-testid='request-new-link'>
          Request a new link
        </ButtonLink>
        <AccessLinks>
          <TextLink to='/login' data-testid='return-to-login-link'>
            Log in
          </TextLink>
        </AccessLinks>
      </AccessPage>
    );

  return (
    <AccessPage
      title='Choose a new password'
      intro={
        <p>
          For <Address>{email}</Address>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <AccountForPasswordManager email={email} />
        <PasswordField
          {...register('newPassword', {
            setValueAs: emptyAsMissing,
            onChange: () => setFailure(null),
          })}
          label='New password'
          hint='Use at least 8 characters.'
          autoComplete='new-password'
          failure={{
            text: errors.newPassword?.message,
            room: [...PASSWORD_PROBLEMS, AUTH_ERROR_MESSAGES.password_unchanged],
          }}
          refused={errors.newPassword?.type === REFUSED}
          busy={isPending}
        />
        <FormMessage message={failure} room={RESET_ROOM} />
        <Button
          type='submit'
          busy={isPending}
          busyLabel='Resetting password…'
          data-testid='reset-button'
        >
          Reset password
        </Button>
      </form>
      <AccessLinks>
        <TextLink to='/login' data-testid='return-to-login-link'>
          Return to log in
        </TextLink>
      </AccessLinks>
    </AccessPage>
  );
}
