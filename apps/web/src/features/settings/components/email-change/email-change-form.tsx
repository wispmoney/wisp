import {zodResolver} from '@hookform/resolvers/zod';
import {AUTH_ERROR_MESSAGES, type Account, INVALID_PASSWORD_CODE} from '@wisp/contracts';
import {useState} from 'react';
import {Controller, useForm, useWatch} from 'react-hook-form';

import {Button} from '@/components/core/button';
import {CodeField, PasswordField, TextField} from '@/components/core/field';
import {StepMovement} from '@/components/core/step-movement';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {REFUSED, showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {EMAIL_CHANGE_FAILED, useChangeEmailRequest} from '../../api/use-change-email-request';
import {EmailChangeDto, emailChangeDtoSchema} from '../../types/email-change.dto';
import {FormButtons} from '../form-buttons';
import {SettingsFormActions} from '../settings-form-actions';
import {useFormFailure} from '../use-form-failure';
import {useSettingsForm, useStepBack} from '../use-settings-form';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const EMPTY = {newEmail: '', currentPassword: '', twoFactorCode: ''};

export function EmailChangeForm({
  currentEmail,
  waitingEmail = '',
}: {
  currentEmail: Account['email'];
  waitingEmail?: string;
}) {
  const {close, hold} = useSettingsForm();
  const [startsFilled, setStartsFilled] = useState(waitingEmail !== '');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const {changeEmailRequest, isPending} = useChangeEmailRequest();
  const twoFactorEnabled = useTwoFactorEnabled();

  const form = useForm<EmailChangeDto>({
    resolver: zodResolver(emailChangeDtoSchema),
    mode: 'onSubmit',
    defaultValues: {...EMPTY, newEmail: waitingEmail},
  });
  const failure = useFormFailure(EMAIL_CHANGE_FAILED, useWatch({control: form.control}));

  const onSubmit = async ({newEmail, currentPassword, twoFactorCode}: EmailChangeDto) => {
    const email = normalizeEmail(newEmail);
    if (email === normalizeEmail(currentEmail)) {
      form.setError('newEmail', {message: 'This is already your email.'}, {shouldFocus: true});
      return;
    }
    const reportFailure = failure.attempt();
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

  const askAnotherEmail = () => {
    setSentTo(null);
    setStartsFilled(false);
    form.reset(EMPTY);
  };
  useStepBack(sentTo ? askAnotherEmail : undefined);

  if (sentTo)
    return (
      <StepMovement step='sent' place={1} className='grid grid-cols-1 gap-4'>
        <div className='grid gap-1 font-text text-copy text-ink-soft'>
          <p>Verification link sent to</p>
          <p className='text-target wrap-anywhere text-ink'>{sentTo}</p>
          <p>Your email changes when you open the link.</p>
        </div>
        <SettingsFormActions>
          <Button autoFocus className='wide:flex-1' onClick={close}>
            Done
          </Button>
          <Button variant='text' className='self-center' onClick={askAnotherEmail}>
            Use a different email
          </Button>
        </SettingsFormActions>
      </StepMovement>
    );

  const {errors} = form.formState;
  return (
    <StepMovement step='form' place={0}>
      <form className='grid grid-cols-1 gap-4' onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <TextField
          {...form.register('newEmail')}
          label='New email'
          type='email'
          autoCapitalize='none'
          autoComplete='email'
          autoCorrect='off'
          spellCheck={false}
          autoFocus={!startsFilled}
          busy={isPending}
          failure={{text: errors.newEmail?.message}}
        />
        <PasswordField
          {...form.register('currentPassword')}
          label='Current password'
          autoComplete='current-password'
          autoFocus={startsFilled}
          busy={isPending}
          failure={{
            text: errors.currentPassword?.message,
            room: [AUTH_ERROR_MESSAGES[INVALID_PASSWORD_CODE]],
          }}
          refused={errors.currentPassword?.type === REFUSED}
        />
        {twoFactorEnabled && (
          <Controller
            control={form.control}
            name='twoFactorCode'
            render={({field: {value = '', onChange, ...field}}) => (
              <CodeField
                {...field}
                value={value}
                onValueChange={onChange}
                label='Code from your authenticator app'
                offersBackupCode
                busy={isPending}
                failure={{
                  text: errors.twoFactorCode?.message,
                  room: [AUTH_ERROR_MESSAGES.two_factor_invalid],
                }}
                refused={errors.twoFactorCode?.type === REFUSED}
              />
            )}
          />
        )}
        <FormButtons
          failure={failure.inPlace}
          line={
            <>
              Wisp sends a verification link to your new address. Your current email,{' '}
              <span className='wrap-anywhere text-ink'>{currentEmail}</span>, stays active until you
              confirm.
            </>
          }
          busy={isPending}
          busyLabel='Sending…'
          submit='Send verification link'
          action='send'
          leaveLocked={isPending}
          onLeave={close}
        />
      </form>
    </StepMovement>
  );
}
