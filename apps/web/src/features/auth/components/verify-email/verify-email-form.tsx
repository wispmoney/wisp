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
    'verifyEmail' | 'isPending' | 'knowsPassword'
  >;
};

export function VerifyEmailForm({email, linkCode, confirmation}: VerifyEmailFormProps) {
  const {verifyEmail, isPending, knowsPassword} = confirmation;
  const asksPassword = !knowsPassword;
  const [code, setCode] = useState(linkCode ?? '');
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState<FormMessageContent | null>(null);
  const [isRefused, setRefused] = useState(false);
  const [passwordProblem, setPasswordProblem] = useState<string>();
  const passwordInput = useRef<HTMLInputElement>(null);
  const messageId = useId();
  const refusal = verificationCodeInvalidMessage({asksPassword});
  const clearProblems = () => {
    setRefused(false);
    setFailure(null);
    setPasswordProblem(undefined);
  };

  const confirm = ({quiet = false} = {}) => {
    clearProblems();
    verifyEmail(
      {email, code, typedPassword: password, quiet},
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
    if (isPending) return;
    if (asksPassword && !password) {
      clearProblems();
      setPasswordProblem('Enter your password.');
      passwordInput.current!.focus();
    } else confirm();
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
          busyLabel='Confirming…'
          disabled={!VERIFICATION_CODE.test(code)}
          data-testid='verify-button'
        >
          Confirm email
        </Button>
      }
    >
      <CodeField
        label='6-digit code'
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
            ref={passwordInput}
            label='Password'
            hintBeside='The password you chose when you signed up.'
            autoComplete='current-password'
            failure={{text: passwordProblem}}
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
