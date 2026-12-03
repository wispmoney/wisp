import {REGEXP_ONLY_DIGITS} from 'input-otp';
import {useState} from 'react';
import {Control, FieldPath, FieldValues} from 'react-hook-form';

import {Button} from '@/components/ui/button';
import {FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {Input} from '@/components/ui/input';
import {InputOTP, InputOTPGroup, InputOTPSlot} from '@/components/ui/input-otp';

type AuthenticatorCodeInputProps = Omit<
  React.ComponentPropsWithoutRef<typeof InputOTP>,
  'maxLength' | 'render' | 'children'
>;

/** Six boxes for the authenticator app's code, digits only. */
export function AuthenticatorCodeInput({value, ...props}: AuthenticatorCodeInputProps) {
  return (
    <InputOTP
      {...props}
      value={value ?? ''}
      maxLength={6}
      pattern={REGEXP_ONLY_DIGITS}
      inputMode='numeric'
      autoComplete='one-time-code'
      containerClassName='w-full'
    >
      {/* Touch-sized on phones and touch screens; with a mouse, 32px squares as tall as the other fields. */}
      <InputOTPGroup className='grid w-full max-w-xs grid-cols-6 gap-1 sm:pointer-fine:max-w-53'>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <InputOTPSlot
            key={index}
            index={index}
            className='h-11 w-full rounded-md border sm:pointer-fine:h-8'
          />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}

type TwoStepCodeFieldProps<T extends FieldValues> = {
  control: Control<T>;
  name: FieldPath<T>;
  id: string;
  disabled?: boolean;
  autoFocus?: boolean;
};

/** The second step of two-factor authentication: a code from the authenticator app, or a backup code. */
export function TwoStepCodeField<T extends FieldValues>({
  control,
  name,
  id,
  disabled = false,
  autoFocus = false,
}: TwoStepCodeFieldProps<T>) {
  const [usesBackupCode, setUsesBackupCode] = useState(false);
  const [switched, setSwitched] = useState(false);

  return (
    <FormField
      control={control}
      name={name}
      render={({field}) => {
        const switchKind = () => {
          field.onChange('');
          setUsesBackupCode((current) => !current);
          setSwitched(true);
        };
        return (
          <FormItem>
            <FormLabel htmlFor={id}>
              {usesBackupCode ? 'Backup code' : 'Code from your authenticator app'}
            </FormLabel>
            <FormControl>
              {usesBackupCode ? (
                <Input
                  {...field}
                  value={field.value ?? ''}
                  id={id}
                  autoComplete='off'
                  autoCapitalize='none'
                  autoCorrect='off'
                  spellCheck={false}
                  autoFocus={autoFocus || switched}
                  disabled={disabled}
                  data-testid='two-step-code-input'
                  className='max-w-xs sm:pointer-fine:max-w-53'
                />
              ) : (
                <AuthenticatorCodeInput
                  {...field}
                  id={id}
                  autoFocus={autoFocus || switched}
                  disabled={disabled}
                  data-testid='two-step-code-input'
                />
              )}
            </FormControl>
            <FormMessage />
            <Button
              type='button'
              variant='link'
              onClick={switchKind}
              disabled={disabled}
              className='h-fit p-0'
            >
              {usesBackupCode ? 'Use your authenticator app' : 'Use a backup code'}
            </Button>
          </FormItem>
        );
      }}
    />
  );
}
