import {AUTH_ERROR_MESSAGES, INVALID_PASSWORD_CODE} from '@wisp/contracts';
import {
  type Control,
  Controller,
  type FieldPathByValue,
  type FieldValues,
  type Path,
} from 'react-hook-form';

import {CodeField, PasswordField} from '@/components/core/field';
import {REFUSED} from '@/utils/reauth';

type ReauthFieldProps<Values extends FieldValues, Name extends Path<Values>> = {
  control: Control<Values>;
  name: Name;
  busy: boolean;
  autoFocus?: boolean;
};

export function CurrentPasswordField<Values extends FieldValues>({
  control,
  name,
  ...props
}: ReauthFieldProps<Values, FieldPathByValue<Values, string>>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({field, fieldState: {error}}) => (
        <PasswordField
          {...field}
          value={field.value ?? ''}
          label='Current password'
          autoComplete='current-password'
          failure={{
            text: error?.message,
            room: [AUTH_ERROR_MESSAGES[INVALID_PASSWORD_CODE]],
          }}
          refused={error?.type === REFUSED}
          {...props}
        />
      )}
    />
  );
}

export function LoginCodeField<Values extends FieldValues>({
  control,
  name,
  busy,
}: ReauthFieldProps<Values, FieldPathByValue<Values, string | undefined>>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({field: {value, onChange, ...field}, fieldState: {error}}) => (
        <CodeField
          {...field}
          value={value ?? ''}
          onValueChange={onChange}
          label='Code from your authenticator app'
          offersBackupCode
          busy={busy}
          failure={{text: error?.message, room: [AUTH_ERROR_MESSAGES.two_factor_invalid]}}
          refused={error?.type === REFUSED}
        />
      )}
    />
  );
}
