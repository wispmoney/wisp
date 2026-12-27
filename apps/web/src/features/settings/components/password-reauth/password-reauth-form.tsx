import type {PasswordReauthRequest} from '@wisp/contracts';
import type {ReactNode} from 'react';
import type {UseFormReturn} from 'react-hook-form';

import {notice} from '@/components/core/notice';
import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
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
import {SettingsFormActions} from '../settings-form-actions';
import type {FormFailure} from '../use-form-failure';

type PasswordReauthFormProps = {
  form: UseFormReturn<PasswordReauthDto>;
  id: string;
  submitLabel: string;
  pendingLabel: string;
  destructive?: boolean;
  testId?: string;
  isPending: boolean;
  onSubmit: (body: PasswordReauthRequest) => Promise<unknown>;
  failure?: string | FormFailure;
  layout?: 'inline' | 'dialog' | 'settings';
  onCancel?: () => void;
  bodyClassName?: string;
  asksForCode?: boolean;
};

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
    const report = typeof failure === 'object' ? failure.attempt() : undefined;
    try {
      await onSubmit({password, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      if (mounted.current && showReauthFailure(form, error)) return;
      if (report) return report(error);
      if (typeof failure !== 'string' || wasToasted(error)) return;
      if (mounted.current) form.setError('root', {message: failure});
      else notice.failure(failure);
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

  const failureAlert = rootError && <FailureAlert>{rootError}</FailureAlert>;

  let content: ReactNode;
  if (layout === 'settings') {
    content = (
      <>
        {fields}
        <SettingsFormActions failure={typeof failure === 'object' ? failure.inPlace : undefined}>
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
        onChange={typeof failure === 'object' ? failure.giveWay : undefined}
        noValidate
      >
        {content}
      </form>
    </Form>
  );
}
