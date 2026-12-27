import {zodResolver} from '@hookform/resolvers/zod';
import type {PasswordReauthRequest} from '@wisp/contracts';
import type {ReactNode} from 'react';
import {useForm, useWatch} from 'react-hook-form';

import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {PasswordReauthDto, passwordReauthDtoSchema} from '../types/password-reauth.dto';
import {FormButtons} from './form-buttons';
import {CurrentPasswordField, LoginCodeField} from './reauth-fields';
import {useFormFailure} from './use-form-failure';
import {useSettingsForm} from './use-settings-form';

type ReauthFormProps = {
  line: ReactNode;
  failure: Parameters<typeof useFormFailure>[0];
  failureOf?: Parameters<typeof useFormFailure>[2];
  submit: string;
  busyLabel: string;
  isPending: boolean;
  action?: 'save' | 'export' | 'delete';
  negative?: boolean;
  passwordOnly?: boolean;
  staysWhileBusy?: boolean;
  onSubmit: (body: PasswordReauthRequest) => Promise<unknown>;
};

export function ReauthForm({
  line,
  failure: messages,
  failureOf,
  submit,
  busyLabel,
  isPending,
  action,
  negative,
  passwordOnly = false,
  staysWhileBusy = false,
  onSubmit,
}: ReauthFormProps) {
  const {close, hold, isLive} = useSettingsForm();
  const asksForCode = useTwoFactorEnabled() && !passwordOnly;
  const form = useForm<PasswordReauthDto>({
    resolver: zodResolver(passwordReauthDtoSchema),
    mode: 'onSubmit',
    defaultValues: {password: '', twoFactorCode: ''},
  });
  const failure = useFormFailure(messages, useWatch({control: form.control}), failureOf);

  const send = async ({password, twoFactorCode}: PasswordReauthDto) => {
    const reportFailure = failure.attempt();
    if (staysWhileBusy) hold(true);
    try {
      await onSubmit({password, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      if (!isLive() || !showReauthFailure(form, error)) reportFailure(error);
    } finally {
      if (staysWhileBusy) hold(false);
    }
  };

  return (
    <form className='grid grid-cols-1 gap-4' onSubmit={form.handleSubmit(send)} noValidate>
      <CurrentPasswordField control={form.control} name='password' busy={isPending} autoFocus />
      {asksForCode && (
        <LoginCodeField control={form.control} name='twoFactorCode' busy={isPending} />
      )}
      <FormButtons
        failure={failure.inPlace}
        line={line}
        busy={isPending}
        busyLabel={busyLabel}
        submit={submit}
        action={action}
        negative={negative}
        leave={isPending && !staysWhileBusy ? 'Close' : 'Cancel'}
        leaveLocked={isPending && staysWhileBusy}
        onLeave={close}
      />
    </form>
  );
}
