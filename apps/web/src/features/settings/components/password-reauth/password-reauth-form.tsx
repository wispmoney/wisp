import type {PasswordReauthRequest} from '@wisp/contracts';
import type {UseFormReturn} from 'react-hook-form';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Button} from '@/components/ui/button';
import {Form, FormField} from '@/components/ui/form';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {ResponsiveDialogClose} from '@/components/ui/responsive-dialog';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {HttpError, wasToasted} from '@/utils/api';
import {reauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import type {PasswordReauthDto} from '../../types/password-reauth.dto';

type PasswordReauthFormProps = {
  form: UseFormReturn<PasswordReauthDto>;
  /** Prefixes the fields' ids. */
  id: string;
  submitLabel: string;
  pendingLabel: string;
  destructive?: boolean;
  testId: string;
  isPending: boolean;
  onSubmit: (body: PasswordReauthRequest) => Promise<unknown>;
  /** Shown under the fields for a failure that is neither a refused password or code nor already toasted. */
  failure?: string;
};

/**
 * A dialog's password re-ask (and two-factor code when it is on) with its Cancel and confirm buttons. A refused password
 * or code shows on its field.
 */
export function PasswordReauthForm({
  form,
  id,
  submitLabel,
  pendingLabel,
  destructive = false,
  testId,
  isPending,
  onSubmit,
  failure,
}: PasswordReauthFormProps) {
  const twoFactorEnabled = useTwoFactorEnabled();

  const submit = async ({password, twoFactorCode}: PasswordReauthDto) => {
    try {
      await onSubmit({password, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      const refused = error instanceof HttpError ? reauthFailure(error) : null;
      if (refused) form.setError(refused.field, {message: refused.message}, {shouldFocus: true});
      else if (failure && !wasToasted(error)) form.setError('root', {message: failure});
    }
  };

  return (
    <Form {...form}>
      <form className='grid items-start gap-4' onSubmit={form.handleSubmit(submit)} noValidate>
        <FormField
          control={form.control}
          name='password'
          render={({field, fieldState}) => (
            <PasswordInputField<PasswordReauthDto, 'password'>
              field={field}
              fieldState={fieldState}
              label='Enter your password to confirm'
              id={`${id}-password`}
              autoComplete='current-password'
              disabled={isPending}
            />
          )}
        />
        {twoFactorEnabled && (
          <TwoFactorCodeField<PasswordReauthDto>
            control={form.control}
            name='twoFactorCode'
            id={`${id}-two-factor-code`}
            disabled={isPending}
          />
        )}
        {form.formState.errors.root && (
          <p role='alert' className='text-body-small text-destructive'>
            {form.formState.errors.root.message}
          </p>
        )}
        <div className='mt-2 flex flex-col justify-end gap-4 pb-4 md:flex-row md:pb-0'>
          <Button
            type='submit'
            variant={destructive ? 'destructive' : 'default'}
            disabled={isPending}
            className='order-1 md:order-2'
            data-testid={testId}
          >
            {isPending ? <PendingLabel>{pendingLabel}</PendingLabel> : submitLabel}
          </Button>
          <ResponsiveDialogClose asChild className='order-2 md:order-1'>
            <Button variant='outline' type='button'>
              Cancel
            </Button>
          </ResponsiveDialogClose>
        </div>
      </form>
    </Form>
  );
}
