import {zodResolver} from '@hookform/resolvers/zod';
import {AUTH_ERROR_MESSAGES, type TwoFactorSetup} from '@wisp/contracts';
import {QRCodeSVG} from 'qrcode.react';
import {type ReactNode, useId, useState} from 'react';
import {Controller, type UseFormReturn, useForm, useWatch} from 'react-hook-form';
import {z} from 'zod';

import {Button, InlineAnchor} from '@/components/core/button';
import {CodeField} from '@/components/core/field';
import {FailingLine} from '@/components/core/gives-way';
import {LayerIntro} from '@/components/core/layer-intro';
import {NumberedSteps} from '@/components/core/numbered-steps';
import {StepMovement} from '@/components/core/step-movement';
import {useWide} from '@/components/core/use-wide';
import {WidestLabel} from '@/components/core/widest-label';
import {useCopy} from '@/hooks/use-copy';
import {errorCode} from '@/utils/api';
import {REFUSED, refuseField} from '@/utils/reauth';
import {saveFile} from '@/utils/save-file';

import {isAlreadyOn, useEnableTwoFactor, useStartTwoFactorSetup} from '../../api/use-two-factor';
import {FormButtons} from '../form-buttons';
import {ReauthForm} from '../reauth-form';
import {SettingsForm} from '../settings-form';
import {SettingsFormActions} from '../settings-form-actions';
import {type FormFailure, useFormFailure} from '../use-form-failure';
import {useSettingsForm, useShowsOnce} from '../use-settings-form';

const enableSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});
type EnableDto = z.infer<typeof enableSchema>;

export function TwoFactorSetupForm() {
  const {close, hold} = useSettingsForm();
  const [setupData, setSetupData] = useState<TwoFactorSetup>();
  const [hasExpired, setHasExpired] = useState(false);
  const [isOn, setIsOn] = useState(false);
  const [backupCodes, setBackupCodes] = useState<string[]>();
  const setup = useStartTwoFactorSetup(setSetupData);
  const enable = useEnableTwoFactor(setBackupCodes);
  const form = useForm<EnableDto>({resolver: zodResolver(enableSchema), defaultValues: {code: ''}});
  const failure = useFormFailure(
    [ENABLE_FAILED, SETUP_EXPIRED],
    useWatch({control: form.control}),
    enableFailure,
  );
  useShowsOnce(setupData !== undefined && !isOn);

  const submit = async ({code}: EnableDto) => {
    const reportFailure = failure.attempt();
    hold(true);
    try {
      await enable.mutateAsync({code});
    } catch (error) {
      if (isAlreadyOn(error)) return setIsOn(true);
      const refusal = invalidCode(error);
      if (refusal) refuseField(form, 'code', AUTH_ERROR_MESSAGES[refusal]);
      else {
        setHasExpired(isExpired(error));
        reportFailure(error);
      }
    } finally {
      hold(false);
    }
  };

  const start = async ({password}: {password: string}) => {
    try {
      await setup.mutateAsync({password});
    } catch (error) {
      if (!isAlreadyOn(error)) throw error;
      setIsOn(true);
    }
  };

  const startAgain = () => {
    setSetupData(undefined);
    setHasExpired(false);
    form.reset();
  };

  const content = () => {
    if (isOn) return <AlreadyOn onDone={close} />;
    if (backupCodes) return <BackupCodes codes={backupCodes} onDone={close} />;
    if (setupData)
      return (
        <AuthenticatorStep
          setupData={setupData}
          form={form}
          isPending={enable.isPending}
          failure={failure}
          onSubmit={submit}
          onStartAgain={hasExpired ? startAgain : undefined}
        />
      );
    return (
      <ReauthForm
        passwordOnly
        staysWhileBusy
        intro='Enter your password to set up two-factor authentication.'
        failure={START_FAILED}
        submit='Continue'
        busyLabel='Checking…'
        isPending={setup.isPending}
        onSubmit={start}
      />
    );
  };
  const step =
    (isOn && 'already on') ||
    (backupCodes && 'backup codes') ||
    (setupData && 'code') ||
    'password';
  return (
    <StepMovement step={step} place={STEPS.indexOf(step)}>
      {content()}
    </StepMovement>
  );
}

const STEPS = ['password', 'code', 'backup codes', 'already on'] as const;

const START_FAILED = "Couldn't start the setup. Try again.";
const ENABLE_FAILED = "Couldn't turn it on. Try again.";
const START_AGAIN = 'Start again';
const SETUP_EXPIRED = AUTH_ERROR_MESSAGES.two_factor_setup_expired;

const isExpired = (error: unknown) => errorCode(error, ['two_factor_setup_expired']) !== undefined;
const enableFailure = (error: unknown) => (isExpired(error) ? SETUP_EXPIRED : ENABLE_FAILED);

const invalidCode = (error: unknown) => errorCode(error, ['two_factor_setup_code_invalid']);

type CopyRowProps = {
  label: string;
  value: string;
  refused: string;
  copyLabel: string;
  shown: ReactNode;
  children?: ReactNode;
};

function CopyRow({label, value, refused, copyLabel, shown, children}: CopyRowProps) {
  const {copy, copied, failed} = useCopy(value);
  return (
    <>
      <p className='text-copy text-pretty text-ink-soft'>
        <FailingLine failure={{text: failed ? refused : undefined, room: [refused]}}>
          {label}
        </FailingLine>
      </p>
      {shown}
      <div className='flex flex-wrap gap-x-5'>
        <Button variant='text' onClick={() => void copy()}>
          <WidestLabel labels={[copyLabel, 'Copied']}>{copied ? 'Copied' : copyLabel}</WidestLabel>
        </Button>
        {children}
      </div>
      <span role='status' className='sr-only'>
        {copied && 'Copied'}
      </span>
    </>
  );
}

function AuthenticatorStep({
  setupData: {otpauthUrl, secret},
  form,
  isPending,
  failure,
  onSubmit,
  onStartAgain,
}: {
  setupData: TwoFactorSetup;
  form: UseFormReturn<EnableDto>;
  isPending: boolean;
  failure: FormFailure;
  onSubmit: (values: EnableDto) => Promise<void>;
  onStartAgain: (() => void) | undefined;
}) {
  const wide = useWide();
  const [qrShown, setQrShown] = useState(false);
  // ISO/IEC 18004: a QR code needs a light quiet zone 4 modules wide.
  const qrCode = (
    <QRCodeSVG
      value={otpauthUrl}
      size={176}
      marginSize={4}
      title='QR code for your authenticator app'
      className='block shrink-0 rounded-field'
    />
  );
  const key = (
    <div role='group' aria-label='Setup key'>
      <CopyRow
        label={wide ? 'Or enter this key' : 'Or enter this key in the app'}
        value={secret}
        refused="Couldn't copy it."
        copyLabel='Copy key'
        shown={
          <p
            className='flex max-w-[calc(16ch+--spacing(4.5))] flex-wrap gap-x-1.5 pt-1 font-mono text-copy text-ink'
            data-testid='two-factor-secret'
          >
            {secret.match(/.{1,4}/g)!.map((part, index) => (
              <span key={index}>{part}</span>
            ))}
          </p>
        }
      >
        {!wide && (
          <Button variant='text' aria-expanded={qrShown} onClick={() => setQrShown(!qrShown)}>
            <WidestLabel labels={['Show QR code', 'Hide QR code']}>
              {qrShown ? 'Hide QR code' : 'Show QR code'}
            </WidestLabel>
          </Button>
        )}
      </CopyRow>
    </div>
  );
  return (
    <SettingsForm
      onSubmit={(event) => {
        if (!onStartAgain) return void form.handleSubmit(onSubmit)(event);
        event.preventDefault();
        onStartAgain();
      }}
      className='font-text'
    >
      <NumberedSteps
        label='Setup steps'
        steps={[
          {
            id: 'app',
            title: 'Add Wisp to your authenticator app',
            body: wide ? (
              <div className='flex flex-wrap items-center gap-x-5 gap-y-3 pt-1'>
                {qrCode}
                <div className='grid min-w-0 flex-[1_1_10rem] gap-3'>
                  <p className='text-copy text-ink-soft'>Scan this QR code</p>
                  {key}
                </div>
              </div>
            ) : (
              <div className='grid grid-cols-1 gap-3'>
                <p>
                  <InlineAnchor href={otpauthUrl}>Open authenticator app</InlineAnchor>
                </p>
                {key}
                {qrShown && qrCode}
              </div>
            ),
          },
          {
            id: 'code',
            title: 'Enter the 6-digit code it shows',
            body: (
              <Controller
                control={form.control}
                name='code'
                render={({field: {onChange, ...field}, fieldState: {error}}) => (
                  <CodeField
                    {...field}
                    onValueChange={onChange}
                    label='6-digit code'
                    busy={isPending}
                    failure={{
                      text: error?.message,
                      room: [AUTH_ERROR_MESSAGES.two_factor_setup_code_invalid],
                    }}
                    refused={error?.type === REFUSED}
                  />
                )}
              />
            ),
          },
        ]}
      />
      <FormButtons
        failure={failure.inPlace}
        busy={isPending}
        busyLabel='Turning on…'
        {...(onStartAgain ? {submit: START_AGAIN, retry: START_AGAIN} : {submit: 'Turn on'})}
      />
    </SettingsForm>
  );
}

function AlreadyOn({onDone}: {onDone: () => void}) {
  const says = useId();
  return (
    <>
      <LayerIntro>
        <span id={says}>Already on. For backup codes, turn it off, then on.</span>
      </LayerIntro>
      <SettingsFormActions>
        <Button autoFocus aria-describedby={says} onClick={onDone}>
          Done
        </Button>
      </SettingsFormActions>
    </>
  );
}

function BackupCodes({codes, onDone}: {codes: string[]; onDone: () => void}) {
  const text = codes.join('\n');
  const download = () =>
    saveFile(new Blob([`${text}\n`], {type: 'text/plain'}), 'wisp-backup-codes.txt');

  return (
    <section
      aria-labelledby='two-factor-backup-codes-title'
      className='grid grid-cols-1 gap-4 font-text'
    >
      <div>
        <h3 id='two-factor-backup-codes-title' className='pb-1 text-row text-ink outline-none'>
          Save your backup codes
        </h3>
        <CopyRow
          label="Two-factor authentication is on. If you can't get to your authenticator app, each code logs you in once. You won't see them again."
          value={text}
          refused="Couldn't copy. Select the codes and copy them."
          copyLabel='Copy codes'
          shown={
            <ul
              role='list'
              className='my-3 grid grid-cols-[repeat(auto-fit,minmax(max(11ch,calc(50%-0.75rem)),1fr))] gap-x-6 gap-y-2 border-y border-rule py-4 font-mono text-copy whitespace-nowrap text-ink'
              aria-label='Backup codes'
              data-testid='two-factor-backup-codes'
            >
              {codes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
          }
        >
          <Button variant='text' onClick={download}>
            Download
          </Button>
        </CopyRow>
      </div>
      <SettingsFormActions>
        <Button onClick={onDone}>Done</Button>
      </SettingsFormActions>
    </section>
  );
}
