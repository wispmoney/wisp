import {zodResolver} from '@hookform/resolvers/zod';
import {type Account, tooManyRequestsMessage} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';
import {useForm, useWatch} from 'react-hook-form';

import {Button} from '@/components/core/button';
import {FailedLineRoom, FailedLoad} from '@/components/core/failed-load';
import {TextField} from '@/components/core/field';
import {HoldRoom} from '@/components/core/hold-room';
import {LayerIntro} from '@/components/core/layer-intro';
import {StepMovement} from '@/components/core/step-movement';
import {EmailAddress} from '@/components/shared/email-address';
import type {Failure} from '@/hooks/use-held-failure';
import {normalizeEmail} from '@/utils/normalize-email';
import {twoFactorCodeOrNothing} from '@/utils/reauth';

import {EMAIL_CHANGE_FAILED, useChangeEmailRequest} from '../../api/use-change-email-request';
import {EmailChangeDto, emailChangeDtoSchema} from '../../types/email-change.dto';
import {FormButtons} from '../form-buttons';
import {CurrentPasswordField, LoginCodeField} from '../reauth-fields';
import {SettingsForm} from '../settings-form';
import {SettingsFormActions} from '../settings-form-actions';
import {useFormFailure} from '../use-form-failure';
import {useReauth} from '../use-reauth';
import {useSettingsForm, useStepBack} from '../use-settings-form';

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
  const hasTyped = useRef(false);
  useEffect(() => {
    if (!asksForAnother && !hasTyped.current) form.setValue('newEmail', waitingEmail);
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
        <div className='grid grid-cols-1 gap-1 font-text text-copy text-ink-soft'>
          <p>Confirmation link sent to</p>
          <p className='text-target text-ink'>
            <EmailAddress>{sentTo}</EmailAddress>
          </p>
          <p>Your email changes when you open the link.</p>
        </div>
        <SettingsFormActions>
          <Button autoFocus className='wide:flex-1' onClick={close}>
            Done
          </Button>
        </SettingsFormActions>
      </StepMovement>
    );

  const {errors} = form.formState;
  return (
    <StepMovement step='form' place={0}>
      <SettingsForm onSubmit={form.handleSubmit(onSubmit)}>
        <LayerIntro>
          You get a link at your new address.{' '}
          <span className='text-ink'>
            <EmailAddress>{currentEmail}</EmailAddress>
          </span>{' '}
          keeps working until you open it.
        </LayerIntro>
        <TextField
          {...form.register('newEmail')}
          onInput={() => (hasTyped.current = true)}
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
            <HoldRoom room={[<FailedLineRoom key='failed' title={LONGEST_CHECK_FAILED} />]}>
              {checkFailure && failure.inPlace.text === undefined && (
                <FailedLoad size='line' isInForm title={CHECK_FAILED} failure={checkFailure} />
              )}
            </HoldRoom>
          }
          busy={isPending}
          busyLabel='Sending…'
          submit='Send confirmation link'
          action='send'
        />
      </SettingsForm>
    </StepMovement>
  );
}
