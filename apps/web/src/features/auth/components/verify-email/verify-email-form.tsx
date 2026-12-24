import {verificationCodeInvalidMessage} from '@wisp/contracts';
import {type FormEvent, useEffect, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {CodeField, PasswordField} from '@/components/core/field';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {errorCode} from '@/utils/api';

import {useVerifyEmail} from '../../api/use-verify-email';
import {VERIFICATION_CODE} from '../../types/email-verify.dto';
import {accessFailureRoom, signUpFailure} from '../../utils/access-failure';
import {AccountForPasswordManager} from '../account-for-password-manager';

const CONFIRM_FAILED = "Couldn't confirm your email. Try again.";
const CONFIRM_ROOM = accessFailureRoom(CONFIRM_FAILED);

type VerifyEmailFormProps = {
  email: string;
  linkCode?: string;
  rememberedPassword?: string;
};

export function VerifyEmailForm({email, linkCode, rememberedPassword}: VerifyEmailFormProps) {
  const {verifyEmail, isPending} = useVerifyEmail();
  const asksPassword = rememberedPassword === undefined;
  const [code, setCode] = useState(linkCode ?? '');
  const [password, setPassword] = useState(rememberedPassword ?? '');
  const [failure, setFailure] = useState<FormMessageContent | null>(null);
  const wrongCode: FormMessageContent = {
    kind: 'failure',
    text: verificationCodeInvalidMessage({asksPassword}),
  };

  const confirm = ({quiet = false} = {}) => {
    setFailure(null);
    verifyEmail(
      {email, code, password, quiet},
      {
        onError: (error) =>
          setFailure(
            errorCode(error, ['verification_code_invalid'])
              ? wrongCode
              : signUpFailure(error, CONFIRM_FAILED),
          ),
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
    <form onSubmit={onSubmit} noValidate>
      <div className='flex flex-col gap-5'>
        <CodeField
          label='6-digit verification code'
          value={code}
          onValueChange={(value) => {
            setCode(value);
            setFailure(null);
          }}
          busy={isPending}
          data-testid='input-otp'
        />
        {asksPassword && (
          <div>
            <AccountForPasswordManager email={email} />
            <PasswordField
              label='Password'
              hint='The password you chose when you signed up.'
              autoComplete='current-password'
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setFailure(null);
              }}
              busy={isPending}
            />
          </div>
        )}
      </div>
      <FormMessage message={failure} room={[...CONFIRM_ROOM, wrongCode]} />
      <Button
        type='submit'
        busy={isPending}
        busyLabel='Verifying…'
        disabled={!VERIFICATION_CODE.test(code) || !password}
        data-testid='verify-button'
      >
        Verify email
      </Button>
    </form>
  );
}
