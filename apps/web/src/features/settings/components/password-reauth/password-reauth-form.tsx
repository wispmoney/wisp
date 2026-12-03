import type {PasswordReauthRequest} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import type {ReactNode} from 'react';
import type {UseFormReturn} from 'react-hook-form';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormField} from '@/components/ui/form';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogFooter,
} from '@/components/ui/responsive-dialog';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {wasToasted} from '@/utils/api';
import {showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import type {PasswordReauthDto} from '../../types/password-reauth.dto';

type PasswordReauthFormProps = {
  form: UseFormReturn<PasswordReauthDto>;
  /** Prefixes the fields' ids. */
  id: string;
  passwordLabel?: string;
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
   * buttons in the dialog's footer, and a failure shows as an alert.
   */
  layout?: 'inline' | 'dialog';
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
  passwordLabel = 'Enter your password to confirm',
  submitLabel,
  pendingLabel,
  destructive = false,
  testId,
  isPending,
  onSubmit,
  failure,
  layout = 'inline',
  bodyClassName,
  asksForCode,
}: PasswordReauthFormProps) {
  const twoFactorEnabled = useTwoFactorEnabled();

  const submit = async ({password, twoFactorCode}: PasswordReauthDto) => {
    try {
      await onSubmit({password, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      if (!showReauthFailure(form, error) && failure && !wasToasted(error))
        form.setError('root', {message: failure});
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
            label={passwordLabel}
            id={`${id}-password`}
            autoComplete='current-password'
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

  let content: ReactNode;
  if (layout === 'dialog') {
    content = (
      <>
        <ResponsiveDialogBody className={bodyClassName}>
          {fields}
          {rootError && (
            <Alert role='alert' variant='destructive'>
              <CircleAlert aria-hidden='true' />
              <AlertDescription className='text-foreground'>{rootError}</AlertDescription>
            </Alert>
          )}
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
        {rootError && (
          <p role='alert' className='text-body-small text-destructive'>
            {rootError}
          </p>
        )}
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
        className={layout === 'dialog' ? 'grid gap-4' : 'grid items-start gap-4'}
        onSubmit={form.handleSubmit(submit)}
        noValidate
      >
        {content}
      </form>
    </Form>
  );
}
