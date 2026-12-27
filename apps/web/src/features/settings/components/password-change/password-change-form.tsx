import {zodResolver} from '@hookform/resolvers/zod';
import {useForm, useWatch} from 'react-hook-form';

import {PasswordField} from '@/components/core/field';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {useChangePassword} from '../../api/use-change-password';
import {PasswordChangeDto, passwordChangeDtoSchema} from '../../types/password-change.dto';
import {FormButtons} from '../form-buttons';
import {CurrentPasswordField, LoginCodeField} from '../reauth-fields';
import {useFormFailure} from '../use-form-failure';
import {useSettingsForm} from '../use-settings-form';

const PASSWORD_CHANGE_FAILED = "Couldn't change your password. Try again.";

export function PasswordChangeForm() {
  const {close, isLive} = useSettingsForm();
  const form = useForm<PasswordChangeDto>({
    resolver: zodResolver(passwordChangeDtoSchema),
    mode: 'onSubmit',
    defaultValues: {currentPassword: '', newPassword: '', twoFactorCode: ''},
  });
  const failure = useFormFailure(PASSWORD_CHANGE_FAILED, useWatch({control: form.control}));
  const {changePassword, isPending} = useChangePassword();
  const twoFactorEnabled = useTwoFactorEnabled();

  async function onSubmit({twoFactorCode, ...formData}: PasswordChangeDto) {
    const reportFailure = failure.attempt();
    try {
      await changePassword({...formData, ...twoFactorCodeOrNothing(twoFactorCode)});
      close();
    } catch (error) {
      const shown = isLive() && showReauthFailure(form, error, {passwordField: 'currentPassword'});
      if (!shown) reportFailure(error);
    }
  }

  const {errors} = form.formState;
  return (
    <form className='grid grid-cols-1 gap-4' onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <CurrentPasswordField
        control={form.control}
        name='currentPassword'
        busy={isPending}
        autoFocus
      />
      <PasswordField
        {...form.register('newPassword')}
        label='New password'
        hint='Use at least 8 characters.'
        autoComplete='new-password'
        busy={isPending}
        failure={{text: errors.newPassword?.message}}
      />
      {twoFactorEnabled && (
        <LoginCodeField control={form.control} name='twoFactorCode' busy={isPending} />
      )}
      <FormButtons
        failure={failure.inPlace}
        line='Changing your password logs out your other devices and ends your access tokens.'
        busy={isPending}
        busyLabel='Changing password…'
        submit='Change password'
        leave={isPending ? 'Close' : 'Cancel'}
        onLeave={close}
      />
    </form>
  );
}
