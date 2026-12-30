import {zodResolver} from '@hookform/resolvers/zod';
import {useForm, useWatch} from 'react-hook-form';

import {PasswordField} from '@/components/core/field';
import {LayerIntro} from '@/components/core/layer-intro';
import {twoFactorCodeOrNothing} from '@/utils/reauth';

import {CHANGE_PASSWORD_KEY, useChangePassword} from '../../api/use-change-password';
import {PasswordChangeDto, passwordChangeDtoSchema} from '../../types/password-change.dto';
import {FormButtons} from '../form-buttons';
import {CurrentPasswordField, LoginCodeField} from '../reauth-fields';
import {SettingsForm} from '../settings-form';
import {useFormFailure} from '../use-form-failure';
import {useReauth} from '../use-reauth';
import {useClosesOnceDone, useSettingsForm} from '../use-settings-form';

const PASSWORD_CHANGE_FAILED = "Couldn't change your password. Try again.";

export function PasswordChangeForm() {
  const {isLive} = useSettingsForm();
  useClosesOnceDone(CHANGE_PASSWORD_KEY);
  const form = useForm<PasswordChangeDto>({
    resolver: zodResolver(passwordChangeDtoSchema),
    mode: 'onSubmit',
    defaultValues: {currentPassword: '', newPassword: '', twoFactorCode: ''},
  });
  const {asksForCode, showFailure} = useReauth(form, {passwordField: 'currentPassword'});
  const failure = useFormFailure(PASSWORD_CHANGE_FAILED, useWatch({control: form.control}));
  const {changePassword, isPending} = useChangePassword();

  async function onSubmit({twoFactorCode, ...formData}: PasswordChangeDto) {
    const reportFailure = failure.attempt();
    try {
      await changePassword({...formData, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      const shown = isLive() && showFailure(error);
      if (!shown) reportFailure(error);
    }
  }

  const {errors} = form.formState;
  return (
    <SettingsForm onSubmit={form.handleSubmit(onSubmit)}>
      <LayerIntro>
        This logs out your other devices, and your access tokens stop working.
      </LayerIntro>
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
      {asksForCode && (
        <LoginCodeField control={form.control} name='twoFactorCode' busy={isPending} />
      )}
      <FormButtons
        failure={failure.inPlace}
        busy={isPending}
        busyLabel='Changing password…'
        submit='Change password'
      />
    </SettingsForm>
  );
}
