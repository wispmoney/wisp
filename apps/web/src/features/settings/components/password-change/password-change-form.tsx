import {zodResolver} from '@hookform/resolvers/zod';
import {useForm} from 'react-hook-form';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Button} from '@/components/ui/button';
import {Form, FormField} from '@/components/ui/form';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {useChangePassword} from '../../api/use-change-password';
import {PasswordChangeDto, passwordChangeDtoSchema} from '../../types/password-change.dto';
import {SettingsFormActions} from '../settings-form';
import {useSettingsForm} from '../use-settings-form';

export function PasswordChangeForm() {
  const {close} = useSettingsForm();
  const form = useForm<PasswordChangeDto>({
    resolver: zodResolver(passwordChangeDtoSchema),
    mode: 'onSubmit',
  });

  const {changePassword, isPending} = useChangePassword();
  const twoFactorEnabled = useTwoFactorEnabled();

  async function onSubmit({twoFactorCode, ...formData}: PasswordChangeDto) {
    await changePassword(
      {...formData, ...twoFactorCodeOrNothing(twoFactorCode)},
      {
        onError: (error) => {
          showReauthFailure(form, error, {
            passwordField: 'currentPassword',
            passwordMessage: 'Invalid current password.',
          });
        },
        onSuccess: close,
      },
    );
  }

  return (
    <Form {...form}>
      <form className='grid gap-4' onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FormField
          control={form.control}
          name='currentPassword'
          render={({field, fieldState}) => (
            <PasswordInputField<PasswordChangeDto, 'currentPassword'>
              field={field}
              fieldState={fieldState}
              label='Current password'
              id='current-password'
              autoComplete='current-password'
              autoFocus
              disabled={isPending}
            />
          )}
        />
        <FormField
          control={form.control}
          name='newPassword'
          render={({field, fieldState}) => (
            <PasswordInputField<PasswordChangeDto, 'newPassword'>
              field={field}
              fieldState={fieldState}
              label='New password'
              description='Use at least 8 characters.'
              id='new-password'
              autoComplete='new-password'
              disabled={isPending}
            />
          )}
        />
        {twoFactorEnabled && (
          <TwoFactorCodeField<PasswordChangeDto>
            control={form.control}
            name='twoFactorCode'
            id='password-change-two-factor-code'
            disabled={isPending}
          />
        )}
        <SettingsFormActions>
          <Button type='submit' disabled={isPending} data-testid='change-password-confirm'>
            {isPending ? <PendingLabel>Changing password…</PendingLabel> : 'Change password'}
          </Button>
          <Button variant='outline' type='button' onClick={close}>
            Cancel
          </Button>
        </SettingsFormActions>
      </form>
    </Form>
  );
}
