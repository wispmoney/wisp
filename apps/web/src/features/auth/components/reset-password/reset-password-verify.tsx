import {zodResolver} from '@hookform/resolvers/zod';
import {AUTH_ERROR_COPY, AUTH_ERROR_MESSAGES, type Account} from '@wisp/contracts';
import {useState} from 'react';
import {useForm} from 'react-hook-form';

import {Button, ButtonLink, TextLink} from '@/components/core/button';
import {PasswordField} from '@/components/core/field';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepForm, StepLinks} from '@/components/core/step-form';
import {errorCode} from '@/utils/api';
import {REFUSED, refuseField} from '@/utils/reauth';

import {usePasswordResetVerify} from '../../api/use-password-reset-verify';
import {
  type PasswordResetVerifyDto,
  passwordResetVerifyDtoSchema,
} from '../../types/password-reset-verify.dto';
import {accessFailure} from '../../utils/access-failure';
import {emptyAsMissing} from '../../utils/typed-value';
import {AccessPage, Address} from '../access-page';
import {AccountForPasswordManager} from '../account-for-password-manager';

const RESET_FAILED = "Couldn't reset your password. Try again.";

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
        intro='Every device was logged out, and your access tokens no longer work. Log in with your new password.'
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
        intro={AUTH_ERROR_COPY.invalid_token.description}
      >
        <ButtonLink to='/reset-password' data-testid='request-new-link'>
          Request a new link
        </ButtonLink>
        <StepLinks>
          <TextLink to='/login' data-testid='return-to-login-link'>
            Log in
          </TextLink>
        </StepLinks>
      </AccessPage>
    );

  return (
    <AccessPage
      title='Choose a new password'
      intro={
        <>
          For <Address>{email}</Address>
        </>
      }
    >
      <StepForm
        onSubmit={handleSubmit(onSubmit)}
        message={failure}
        action={
          <Button
            type='submit'
            busy={isPending}
            busyLabel='Resetting password…'
            data-testid='reset-button'
          >
            Reset password
          </Button>
        }
      >
        <AccountForPasswordManager email={email} />
        <PasswordField
          {...register('newPassword', {
            setValueAs: emptyAsMissing,
            onChange: () => setFailure(null),
          })}
          label='New password'
          hint='Use at least 8 characters.'
          hintBeside
          autoComplete='new-password'
          failure={{text: errors.newPassword?.message}}
          refused={errors.newPassword?.type === REFUSED}
          busy={isPending}
        />
      </StepForm>
      <StepLinks>
        <TextLink to='/login' data-testid='return-to-login-link'>
          Return to log in
        </TextLink>
      </StepLinks>
    </AccessPage>
  );
}
