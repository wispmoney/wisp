import {zodResolver} from '@hookform/resolvers/zod';
import type {Account} from '@wisp/contracts';
import {useEffect, useState} from 'react';
import {useForm} from 'react-hook-form';

import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {Input} from '@/components/ui/input';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {useFailureReport} from '@/hooks/use-failure-report';
import {showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {EMAIL_CHANGE_FAILED, useChangeEmailRequest} from '../../api/use-change-email-request';
import {EmailChangeDto, emailChangeDtoSchema} from '../../types/email-change.dto';
import {SettingsFormActions} from '../settings-form';
import {useSettingsForm} from '../use-settings-form';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function EmailChangeForm({currentEmail}: {currentEmail: Account['email']}) {
  const {close, hold} = useSettingsForm();
  useEffect(() => () => hold(false), [hold]);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const {changeEmailRequest, isPending} = useChangeEmailRequest();
  const twoFactorEnabled = useTwoFactorEnabled();
  const failure = useFailureReport(EMAIL_CHANGE_FAILED);
  const {trackOpen} = failure;
  useEffect(() => trackOpen(true), [trackOpen]);

  const form = useForm<EmailChangeDto>({
    resolver: zodResolver(emailChangeDtoSchema),
    mode: 'onSubmit',
    defaultValues: {newEmail: '', currentPassword: ''},
  });

  const onSubmit = async ({newEmail, currentPassword, twoFactorCode}: EmailChangeDto) => {
    const email = normalizeEmail(newEmail);
    if (email === normalizeEmail(currentEmail)) {
      form.setError('newEmail', {message: 'This is already your email.'}, {shouldFocus: true});
      return;
    }
    const reportFailure = failure.attempt();
    // A request left running could replace the link for a newer address, which then fails to open.
    hold(true);
    try {
      await changeEmailRequest({
        newEmail: email,
        currentPassword,
        ...twoFactorCodeOrNothing(twoFactorCode),
      });
      setSentTo(email);
    } catch (error) {
      if (!showReauthFailure(form, error, {passwordField: 'currentPassword'})) reportFailure(error);
    } finally {
      hold(false);
    }
  };

  const useDifferentEmail = () => {
    setSentTo(null);
    form.reset();
  };

  if (sentTo)
    return (
      <div className='grid gap-4'>
        <div className='grid gap-1 text-body-small text-muted-foreground'>
          <p>We sent a verification link to</p>
          <p
            className='text-body font-medium break-all text-foreground'
            data-testid='email-change-sent-to'
          >
            {sentTo}
          </p>
          <p>Your email changes when you open the link.</p>
        </div>
        <SettingsFormActions>
          <Button type='button' autoFocus onClick={close} data-testid='email-change-done-button'>
            Done
          </Button>
          <Button
            variant='outline'
            type='button'
            onClick={useDifferentEmail}
            data-testid='use-different-email-button'
          >
            Use a different email
          </Button>
        </SettingsFormActions>
      </div>
    );

  return (
    <Form {...form}>
      <form className='grid gap-4' onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <p className='text-body-small text-muted-foreground'>
          We&apos;ll send a verification link to your new address. Your current email,{' '}
          <span className='break-all text-foreground'>{currentEmail}</span>, stays active until you
          confirm.
        </p>
        {failure.failed && <FailureAlert>{EMAIL_CHANGE_FAILED}</FailureAlert>}
        <FormField
          control={form.control}
          name='newEmail'
          render={({field}) => (
            <FormItem>
              <FormLabel>New email</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  id='newEmail'
                  type='email'
                  autoCapitalize='none'
                  autoComplete='email'
                  autoCorrect='off'
                  spellCheck={false}
                  autoFocus
                  disabled={isPending}
                  data-testid='new-email-input'
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name='currentPassword'
          render={({field, fieldState}) => (
            <PasswordInputField<EmailChangeDto, 'currentPassword'>
              field={field}
              fieldState={fieldState}
              label='Current password'
              id='email-change-current-password'
              autoComplete='current-password'
              disabled={isPending}
            />
          )}
        />
        {twoFactorEnabled && (
          <TwoFactorCodeField<EmailChangeDto>
            control={form.control}
            name='twoFactorCode'
            id='email-change-two-factor-code'
            disabled={isPending}
          />
        )}
        {/* Leaving while the link is on its way is allowed: a failure then arrives as a toast. */}
        <SettingsFormActions>
          <Button type='submit' disabled={isPending} data-testid='send-verification-link-button'>
            {isPending ? <PendingLabel>Sending…</PendingLabel> : 'Send verification link'}
          </Button>
          <Button variant='outline' type='button' disabled={isPending} onClick={close}>
            Cancel
          </Button>
        </SettingsFormActions>
      </form>
    </Form>
  );
}
