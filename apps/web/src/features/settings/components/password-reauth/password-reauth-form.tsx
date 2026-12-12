import type {PasswordReauthRequest} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import type {ReactNode} from 'react';
import type {UseFormReturn} from 'react-hook-form';
import {toast} from 'sonner';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {FieldError} from '@/components/ui/field-error';
import {Form, FormField} from '@/components/ui/form';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogFooter,
} from '@/components/ui/responsive-dialog';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {useMounted} from '@/hooks/use-mounted';
import {wasToasted} from '@/utils/api';
import {showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import type {PasswordReauthDto} from '../../types/password-reauth.dto';
import {SettingsFormActions} from '../settings-form';

type PasswordReauthFormProps = {
  form: UseFormReturn<PasswordReauthDto>;
  /** Prefixes the fields' ids. */
  id: string;
  submitLabel: string;
  pendingLabel: string;
  destructive?: boolean;
  testId?: string;
  isPending: boolean;
  onSubmit: (body: PasswordReauthRequest) => Promise<unknown>;
  /** Shown under the fields for a failure that is neither a refused password or code nor already toasted. */
  failure?: string;
  /**
   * `dialog` fills a dialog without its own `ResponsiveDialogBody`: the fields go in a body with `bodyClassName`, the
   * buttons in the dialog's footer, and a failure shows as an alert. `settings` is a form inside Settings, whose Cancel
   * calls `onCancel`.
   */
  layout?: 'inline' | 'dialog' | 'settings';
  onCancel?: () => void;
  bodyClassName?: string;
  /** Asks for the two-factor code; by default while two-factor authentication is on. */
  asksForCode?: boolean;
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
  layout = 'inline',
  onCancel,
  bodyClassName,
  asksForCode,
}: PasswordReauthFormProps) {
  const twoFactorEnabled = useTwoFactorEnabled();
  const mounted = useMounted();

  const submit = async ({password, twoFactorCode}: PasswordReauthDto) => {
    try {
      await onSubmit({password, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      if (mounted.current && showReauthFailure(form, error)) return;
      if (!failure || wasToasted(error)) return;
      if (mounted.current) form.setError('root', {message: failure});
      else toast.error(failure);
    }
  };

  const rootError = form.formState.errors.root?.message;
  const fields = (
    <>
      <FormField
        control={form.control}
        name='password'
        render={({field, fieldState}) => (
          <PasswordInputField<PasswordReauthDto, 'password'>
            field={field}
            fieldState={fieldState}
            label='Current password'
            id={`${id}-password`}
            autoComplete='current-password'
            autoFocus={layout === 'settings'}
            disabled={isPending}
          />
        )}
      />
      {(asksForCode ?? twoFactorEnabled) && (
        <TwoFactorCodeField<PasswordReauthDto>
          control={form.control}
          name='twoFactorCode'
          id={`${id}-two-factor-code`}
          disabled={isPending}
        />
      )}
    </>
  );
  const submitButton = (className: string) => (
    <Button
      type='submit'
      variant={destructive ? 'destructive' : 'default'}
      disabled={isPending}
      className={className}
      data-testid={testId}
    >
      {isPending ? <PendingLabel>{pendingLabel}</PendingLabel> : submitLabel}
    </Button>
  );

  const failureAlert = rootError && (
    <Alert role='alert' variant='destructive'>
      <CircleAlert aria-hidden='true' />
      <AlertDescription>{rootError}</AlertDescription>
    </Alert>
  );

  let content: ReactNode;
  if (layout === 'settings') {
    content = (
      <>
        {fields}
        {failureAlert}
        <SettingsFormActions>
          {submitButton('')}
          <Button variant='outline' type='button' onClick={onCancel} disabled={isPending}>
            Cancel
          </Button>
        </SettingsFormActions>
      </>
    );
  } else if (layout === 'dialog') {
    content = (
      <>
        <ResponsiveDialogBody className={bodyClassName}>
          {fields}
          {failureAlert}
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter className='gap-2'>
          {submitButton('max-sm:h-11 md:order-2')}
          <ResponsiveDialogClose asChild>
            <Button
              type='button'
              variant='outline'
              disabled={isPending}
              className='max-sm:h-11 md:order-1'
            >
              Cancel
            </Button>
          </ResponsiveDialogClose>
        </ResponsiveDialogFooter>
      </>
    );
  } else {
    content = (
      <>
        {fields}
        {rootError && <FieldError role='alert'>{rootError}</FieldError>}
        <div className='mt-2 flex flex-col justify-end gap-4 pb-4 md:flex-row md:pb-0'>
          {submitButton('order-1 md:order-2')}
          <ResponsiveDialogClose asChild className='order-2 md:order-1'>
            <Button variant='outline' type='button'>
              Cancel
            </Button>
          </ResponsiveDialogClose>
        </div>
      </>
    );
  }

  return (
    <Form {...form}>
      <form
        className={layout === 'inline' ? 'grid items-start gap-4' : 'grid gap-4'}
        onSubmit={form.handleSubmit(submit)}
        noValidate
      >
        {content}
      </form>
    </Form>
  );
}
