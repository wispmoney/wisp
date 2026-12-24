import {zodResolver} from '@hookform/resolvers/zod';
import {useRef, useState} from 'react';
import {useForm} from 'react-hook-form';

import {Button, TextLink} from '@/components/core/button';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {cn} from '@/utils/cn';

import {usePasswordResetRequest} from '../../api/use-password-reset-request';
import {
  type PasswordResetRequestDto,
  passwordResetRequestDtoSchema,
} from '../../types/password-reset-request.dto';
import {accessFailure, accessFailureRoom} from '../../utils/access-failure';
import {emptyAsMissing} from '../../utils/typed-value';
import {AccessLinks, AccessPage, Address} from '../access-page';
import {EmailField} from '../email-field';

const REQUEST_FAILED = "Couldn't send the link. Try again.";
const RESENT: FormMessageContent = {kind: 'info', text: 'We sent a new reset link.'};
const REQUEST_ROOM = accessFailureRoom(REQUEST_FAILED);

export function ResetPasswordRequest() {
  const {requestPasswordReset, isPending} = usePasswordResetRequest();
  const [sentTo, setSentTo] = useState<string>();
  const [hasResent, setHasResent] = useState(false);
  const askAgainButton = useRef<HTMLButtonElement>(null);
  const [message, setMessage] = useState<FormMessageContent | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: {errors},
  } = useForm<PasswordResetRequestDto>({resolver: zodResolver(passwordResetRequestDtoSchema)});

  const send = (request: PasswordResetRequestDto, onSent: () => void) => {
    setMessage(null);
    requestPasswordReset(request, {
      onSuccess: onSent,
      onError: (error) => setMessage(accessFailure(error, REQUEST_FAILED)),
    });
  };

  const onResent = () => {
    setHasResent(true);
    askAgainButton.current!.focus();
  };

  const askAgain = () => {
    reset();
    setSentTo(undefined);
    setHasResent(false);
    setMessage(null);
  };

  const logIn = (
    <AccessLinks>
      <TextLink to='/login' data-testid='return-to-login-link'>
        Log in
      </TextLink>
    </AccessLinks>
  );

  if (sentTo !== undefined)
    return (
      <AccessPage
        title='Check your email'
        intro={
          <>
            <p>
              If <Address>{sentTo}</Address> matches an account, we&apos;ve sent a link to reset
              your password.
            </p>
            <p>It can take a few minutes. Check your spam folder if it doesn&apos;t arrive.</p>
          </>
        }
      >
        <FormMessage message={hasResent ? RESENT : message} room={REQUEST_ROOM} />
        <div className={cn(hasResent && 'invisible')}>
          <Button
            busy={isPending}
            busyLabel='Sending link…'
            onClick={() => send({email: sentTo}, onResent)}
            data-testid='resend-button'
          >
            Resend email
          </Button>
        </div>
        <AccessLinks>
          <Button
            ref={askAgainButton}
            variant='text'
            aria-disabled={isPending || undefined}
            onClick={() => !isPending && askAgain()}
            data-testid='use-different-email-button'
          >
            Use a different email
          </Button>
        </AccessLinks>
        {logIn}
      </AccessPage>
    );

  return (
    <AccessPage
      title='Reset your password'
      intro={
        <p>
          Enter your account&apos;s email address, and we&apos;ll send you a link to reset your
          password.
        </p>
      }
    >
      <form
        onSubmit={handleSubmit((request) => send(request, () => setSentTo(request.email)))}
        noValidate
      >
        <EmailField
          {...register('email', {setValueAs: emptyAsMissing, onChange: () => setMessage(null)})}
          problem={errors.email?.message}
          busy={isPending}
          data-testid='email-input'
        />
        <FormMessage message={message} room={REQUEST_ROOM} />
        <Button
          type='submit'
          busy={isPending}
          busyLabel='Sending link…'
          data-testid='continue-button'
        >
          Send reset link
        </Button>
      </form>
      {logIn}
    </AccessPage>
  );
}
