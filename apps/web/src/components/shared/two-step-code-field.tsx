import {Control, FieldPath, FieldValues} from 'react-hook-form';

import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {Input} from '@/components/ui/input';

type TwoStepCodeFieldProps<T extends FieldValues> = {
  control: Control<T>;
  name: FieldPath<T>;
  id: string;
  disabled?: boolean;
  autoFocus?: boolean;
};

/** The second step of two-step login: a code from the authenticator app, or a backup code. */
export function TwoStepCodeField<T extends FieldValues>({
  control,
  name,
  id,
  disabled = false,
  autoFocus = false,
}: TwoStepCodeFieldProps<T>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({field}) => (
        <FormItem>
          <FormLabel htmlFor={id}>Code from your authenticator app</FormLabel>
          <FormControl>
            <Input
              {...field}
              value={field.value ?? ''}
              id={id}
              autoComplete='one-time-code'
              autoCapitalize='none'
              autoCorrect='off'
              spellCheck={false}
              autoFocus={autoFocus}
              disabled={disabled}
              data-testid='two-step-code-input'
            />
          </FormControl>
          <FormDescription>No phone? Enter one of your backup codes.</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
