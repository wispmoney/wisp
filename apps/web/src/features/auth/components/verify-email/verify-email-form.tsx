import {zodResolver} from '@hookform/resolvers/zod';
import {REGEXP_ONLY_DIGITS} from 'input-otp';
import {CircleAlert} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {useForm} from 'react-hook-form';

import {PendingLabel} from '@/components/shared/pending-label';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormMessage} from '@/components/ui/form';
import {InputOTP, InputOTPGroup, InputOTPSlot} from '@/components/ui/input-otp';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {wasToasted} from '@/utils/api';

import {useVerifyEmail} from '../../api/use-verify-email';
import {EmailVerifyForm, emailVerifyFormSchema} from '../../types/email-verify.dto';

type VerifyEmailFormProps = {
  email: string;
  /** The code from the emailed link, if the screen was opened from it. */
  linkCode?: string;
  /** The password this tab kept from sign-up or login; without it the form asks for it. */
  rememberedPassword?: string;
};

export function VerifyEmailForm({email, linkCode, rememberedPassword}: VerifyEmailFormProps) {
  const {verifyEmail, isPending: isVerifying} = useVerifyEmail();
  const asksPassword = rememberedPassword === undefined;
  // Kept out of the form's errors, which would disable the button until a field changes.
  const [failure, setFailure] = useState<string | null>(null);

  const form = useForm<EmailVerifyForm>({
    resolver: zodResolver(emailVerifyFormSchema),
    mode: 'onChange',
    defaultValues: {code: linkCode ?? '', password: rememberedPassword ?? ''},
  });

  async function confirm({code, password}: EmailVerifyForm, quiet = false) {
    setFailure(null);
    await verifyEmail(
      {email, code, password, quiet},
      {
        onError: (error) => {
          if (error.status === 400) {
            setFailure(
              asksPassword
                ? 'The code or password is wrong, or the code has expired.'
                : 'This code is invalid or has expired.',
            );
          } else if (!wasToasted(error)) {
            setFailure("Couldn't confirm your email. Try again.");
          }
        },
      },
    ).catch(() => undefined);
  }

  const onSubmit = (values: EmailVerifyForm) => confirm(values);

  // The effect runs after every render; the ref keeps the link to one automatic confirmation.
  const submittedLink = useRef(false);
  useEffect(() => {
    if (submittedLink.current || !linkCode || asksPassword) return;
    submittedLink.current = true;
    void form.handleSubmit((values) => confirm(values, true))();
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className='flex flex-col gap-3'>
        <FormField
          control={form.control}
          name='code'
          render={({field}) => (
            <FormItem className='flex flex-col items-center'>
              <FormControl>
                <InputOTP
                  data-testid='input-otp'
                  maxLength={6}
                  {...field}
                  value={String(field.value || '')}
                  pattern={REGEXP_ONLY_DIGITS}
                  inputMode='numeric'
                  autoComplete='one-time-code'
                  aria-label='6-digit verification code'
                  containerClassName='w-full justify-center'
                  disabled={isVerifying}
                >
                  <InputOTPGroup className='grid w-full max-w-xs grid-cols-6 gap-1'>
                    <InputOTPSlot index={0} className='h-11 w-full rounded-md border' />
                    <InputOTPSlot index={1} className='h-11 w-full rounded-md border' />
                    <InputOTPSlot index={2} className='h-11 w-full rounded-md border' />
                    <InputOTPSlot index={3} className='h-11 w-full rounded-md border' />
                    <InputOTPSlot index={4} className='h-11 w-full rounded-md border' />
                    <InputOTPSlot index={5} className='h-11 w-full rounded-md border' />
                  </InputOTPGroup>
                </InputOTP>
              </FormControl>
              <FormMessage className='pt-1 text-center' />
            </FormItem>
          )}
        />
        {asksPassword && (
          <FormField
            control={form.control}
            name='password'
            render={({field, fieldState}) => (
              <PasswordInputField<EmailVerifyForm, 'password'>
                field={field}
                fieldState={fieldState}
                label='Password'
                description='The password you chose when you signed up.'
                id='verify-password'
                autoComplete='current-password'
                disabled={isVerifying}
              />
            )}
          />
        )}
        {failure && (
          <Alert variant='destructive' role='alert'>
            <CircleAlert aria-hidden='true' />
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        )}
        <Button
          type='submit'
          disabled={isVerifying || !form.formState.isValid}
          className='mt-1 w-full'
          data-testid='verify-button'
        >
          {isVerifying ? <PendingLabel>Verifying…</PendingLabel> : <span>Verify email</span>}
        </Button>
      </form>
    </Form>
  );
}
