import {verificationCodeInvalidMessage} from '@wisp/contracts';
import {type FormEvent, useEffect, useId, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {CodeField, PasswordField} from '@/components/core/field';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepForm} from '@/components/core/step-form';
import {errorCode} from '@/utils/api';

import type {useVerifyEmail} from '../../api/use-verify-email';
import {VERIFICATION_CODE} from '../../types/email-verify.dto';
import {asFailure, signUpFailure} from '../../utils/access-failure';
import {AccountForPasswordManager} from '../account-for-password-manager';

const CONFIRM_FAILED = "Couldn't confirm your email. Try again.";

type VerifyEmailFormProps = {
  email: string;
  linkCode?: string;
  confirmation: Pick<
    ReturnType<typeof useVerifyEmail>,
    'verifyEmail' | 'isPending' | 'rememberedPassword'
  >;
};

export function VerifyEmailForm({email, linkCode, confirmation}: VerifyEmailFormProps) {
  const {verifyEmail, isPending, rememberedPassword} = confirmation;
  const asksPassword = rememberedPassword === undefined;
  const [code, setCode] = useState(linkCode ?? '');
  const [password, setPassword] = useState(rememberedPassword ?? '');
  const [failure, setFailure] = useState<FormMessageContent | null>(null);
  const [isRefused, setRefused] = useState(false);
  const messageId = useId();
  const refusal = verificationCodeInvalidMessage({asksPassword});
  const clearProblems = () => {
    setRefused(false);
    setFailure(null);
  };

  const confirm = ({quiet = false} = {}) => {
    clearProblems();
    verifyEmail(
      {email, code, password, quiet},
      {
        onError: (error) => {
          if (errorCode(error, ['verification_code_invalid'])) {
            setRefused(true);
            if (asksPassword) setFailure(asFailure(refusal));
          } else setFailure(signUpFailure(error, CONFIRM_FAILED));
        },
      },
    );
  };

  const submittedLink = useRef(false);
  useEffect(() => {
    if (submittedLink.current || !linkCode || asksPassword) return;
    submittedLink.current = true;
    confirm({quiet: true});
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!isPending) confirm();
  };

  return (
    <StepForm
      onSubmit={onSubmit}
      message={failure}
      messageId={messageId}
      action={
        <Button
          type='submit'
          busy={isPending}
          busyLabel='Verifying…'
          disabled={!VERIFICATION_CODE.test(code) || !password}
          data-testid='verify-button'
        >
          Verify email
        </Button>
      }
    >
      <CodeField
        label='6-digit verification code'
        value={code}
        onValueChange={(value) => {
          setCode(value);
          clearProblems();
        }}
        failure={{text: isRefused && !asksPassword ? refusal : undefined}}
        {...(isRefused && asksPassword && {'aria-invalid': true, 'aria-describedby': messageId})}
        refused={isRefused}
        busy={isPending}
        data-testid='input-otp'
      />
      {asksPassword && (
        <div>
          <AccountForPasswordManager email={email} />
          <PasswordField
            label='Password'
            hintBeside='The password you chose when you signed up.'
            autoComplete='current-password'
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              clearProblems();
            }}
            busy={isPending}
          />
        </div>
      )}
    </StepForm>
  );
}
