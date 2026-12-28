import {zodResolver} from '@hookform/resolvers/zod';
import {type Account, tooManyRequestsMessage} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';
import {useForm, useWatch} from 'react-hook-form';

import {Button} from '@/components/core/button';
import {FailedLineRoom, FailedLoad} from '@/components/core/failed-load';
import {TextField} from '@/components/core/field';
import {HoldRoom} from '@/components/core/hold-room';
import {StepMovement} from '@/components/core/step-movement';
import type {Failure} from '@/hooks/use-held-failure';
import {twoFactorCodeOrNothing} from '@/utils/reauth';

import {EMAIL_CHANGE_FAILED, useChangeEmailRequest} from '../../api/use-change-email-request';
import {EmailChangeDto, emailChangeDtoSchema} from '../../types/email-change.dto';
import {FormButtons} from '../form-buttons';
import {CurrentPasswordField, LoginCodeField} from '../reauth-fields';
import {SettingsFormActions} from '../settings-form-actions';
import {useFormFailure} from '../use-form-failure';
import {useReauth} from '../use-reauth';
import {useSettingsForm, useStepBack} from '../use-settings-form';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const CHECK_FAILED = "Couldn't check if an email change is already waiting";
const LONGEST_CHECK_FAILED = `${CHECK_FAILED}. ${tooManyRequestsMessage(60)}`;

const EMPTY = {newEmail: '', currentPassword: '', twoFactorCode: ''};

export function EmailChangeForm({
  currentEmail,
  waitingEmail = '',
  checkFailure,
}: {
  currentEmail: Account['email'];
  waitingEmail?: string;
  checkFailure?: Failure;
}) {
  const {close, hold} = useSettingsForm();
  const [asksForAnother, setAsksForAnother] = useState(false);
  const isFilledIn = waitingEmail !== '' && !asksForAnother;
  const [sentTo, setSentTo] = useState<string | null>(null);
  const {changeEmailRequest, isPending} = useChangeEmailRequest();

  const form = useForm<EmailChangeDto>({
    resolver: zodResolver(emailChangeDtoSchema),
    mode: 'onSubmit',
    defaultValues: {...EMPTY, newEmail: waitingEmail},
  });
  const filledIn = useRef(waitingEmail);
  useEffect(() => {
    if (asksForAnother || form.getValues('newEmail') !== filledIn.current) return;
    form.setValue('newEmail', waitingEmail);
    filledIn.current = waitingEmail;
  }, [form, asksForAnother, waitingEmail]);
  const {asksForCode, showFailure} = useReauth(form, {passwordField: 'currentPassword'});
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
      if (!showFailure(error)) reportFailure(error);
    } finally {
      hold(false);
    }
  };

  const askAnotherEmail = () => {
    setSentTo(null);
    setAsksForAnother(true);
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
  const whatHappens = (
    <>
      Wisp sends a verification link to your new address. Your current email,{' '}
      <span className='wrap-anywhere text-ink'>{currentEmail}</span>, stays active until you
      confirm.
    </>
  );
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
          autoFocus={!isFilledIn}
          busy={isPending}
          failure={{text: errors.newEmail?.message}}
        />
        <CurrentPasswordField
          control={form.control}
          name='currentPassword'
          busy={isPending}
          autoFocus={isFilledIn}
        />
        {asksForCode && (
          <LoginCodeField control={form.control} name='twoFactorCode' busy={isPending} />
        )}
        <FormButtons
          failure={failure.inPlace}
          line={
            <HoldRoom
              room={[whatHappens, <FailedLineRoom key='failed' title={LONGEST_CHECK_FAILED} />]}
            >
              {checkFailure && failure.inPlace.text === undefined ? (
                <FailedLoad size='line' isInForm title={CHECK_FAILED} failure={checkFailure} />
              ) : (
                whatHappens
              )}
            </HoldRoom>
          }
          busy={isPending}
          busyLabel='Sending…'
          submit='Send verification link'
          action='send'
        />
      </form>
    </StepMovement>
  );
}
