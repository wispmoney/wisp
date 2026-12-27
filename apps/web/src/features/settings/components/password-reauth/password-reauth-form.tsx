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
  bodyClassName?: string;
  asksForCode?: boolean;
} & (
  | {layout: 'settings'; failure: FormFailure; onCancel: () => void}
  | {layout?: 'inline' | 'dialog'; failure?: string; onCancel?: undefined}
);

export function PasswordReauthForm({
  form,
  id,
  submitLabel,
  pendingLabel,
  destructive = false,
  testId,
  isPending,
  onSubmit,
  bodyClassName,
  asksForCode,
  ...place
}: PasswordReauthFormProps) {
  const {layout = 'inline'} = place;
  const twoFactorEnabled = useTwoFactorEnabled();
  const mounted = useMounted();

  const reportHere = (error: unknown) => {
    if (place.layout === 'settings' || !place.failure || wasToasted(error)) return;
    if (mounted.current) form.setError('root', {message: place.failure});
    else notice.failure(place.failure);
  };

  const submit = async ({password, twoFactorCode}: PasswordReauthDto) => {
    const report = place.layout === 'settings' ? place.failure.attempt() : reportHere;
    try {
      await onSubmit({password, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      if (mounted.current && showReauthFailure(form, error)) return;
      report(error);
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
  if (place.layout === 'settings') {
    content = (
      <>
        {fields}
        <SettingsFormActions failure={place.failure.inPlace}>
          {submitButton('')}
          <Button variant='outline' type='button' onClick={place.onCancel} disabled={isPending}>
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
