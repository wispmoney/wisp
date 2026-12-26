import {zodResolver} from '@hookform/resolvers/zod';
import {useState} from 'react';
import {useForm} from 'react-hook-form';

import {Button, TextLink} from '@/components/core/button';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepForm, StepLinks} from '@/components/core/step-form';

import {usePasswordResetRequest} from '../../api/use-password-reset-request';
import {
  type PasswordResetRequestDto,
  passwordResetRequestDtoSchema,
} from '../../types/password-reset-request.dto';
import {accessFailure} from '../../utils/access-failure';
import {emptyAsMissing} from '../../utils/typed-value';
import {AccessPage, Address, Paragraphs} from '../access-page';
import {EmailField} from '../email-field';
import {ResendButton} from '../resend-button';
import {useTypedEmail} from '../use-typed-email';

const REQUEST_FAILED = "Couldn't send the link. Try again.";

export function ResetPasswordRequest() {
  const typedEmail = useTypedEmail();
  const {requestPasswordReset, isPending} = usePasswordResetRequest();
  const [sentTo, setSentTo] = useState<string>();
  const [message, setMessage] = useState<FormMessageContent | null>(null);
  const {
    register,
    handleSubmit,
    getValues,
    reset,
    formState: {errors},
  } = useForm<PasswordResetRequestDto>({
    resolver: zodResolver(passwordResetRequestDtoSchema),
    defaultValues: {email: typedEmail.typed},
  });
  const failureOf = (error: unknown) => accessFailure(error, REQUEST_FAILED);

  const send = (request: PasswordResetRequestDto) => {
    setMessage(null);
    requestPasswordReset(request, {
      onSuccess: () => setSentTo(request.email),
      onError: (error) => setMessage(failureOf(error)),
    });
  };

  const askAgain = () => {
    reset({email: ''});
    setSentTo(undefined);
  };

  const logIn = (
    <TextLink to='/login' data-testid='return-to-login-link'>
      Log in
    </TextLink>
  );

  if (sentTo !== undefined)
    return (
      <AccessPage
        title='Check your email'
        intro={
          <Paragraphs>
            <p>
              If <Address>{sentTo}</Address> matches an account, a link to reset your password is on
              its way.
            </p>
            <p>It can take a few minutes. Check your spam folder if it doesn&apos;t arrive.</p>
          </Paragraphs>
        }
        onHelp={() => typedEmail.keep(sentTo)}
      >
        <StepLinks
          above={
            <ResendButton
              sent='Link sent'
              isPending={isPending}
              onResend={(answer) => requestPasswordReset({email: sentTo}, answer)}
              failureOf={failureOf}
            />
          }
        >
          <Button
            variant='text'
            locked={isPending}
            onClick={askAgain}
            data-testid='use-different-email-button'
          >
            Use a different email
          </Button>
          {logIn}
        </StepLinks>
      </AccessPage>
    );

  return (
    <AccessPage
      title='Reset your password'
      intro="Enter your account's email address to get a link that resets your password."
      onHelp={() => typedEmail.keep(getValues('email'))}
    >
      <StepForm
        onSubmit={handleSubmit(send)}
        message={message}
        action={
          <Button
            type='submit'
            busy={isPending}
            busyLabel='Sending link…'
            data-testid='continue-button'
          >
            Send reset link
          </Button>
        }
      >
        <EmailField
          {...register('email', {setValueAs: emptyAsMissing, onChange: () => setMessage(null)})}
          problem={errors.email?.message}
          busy={isPending}
          data-testid='email-input'
        />
      </StepForm>
      <StepLinks>{logIn}</StepLinks>
    </AccessPage>
  );
}
