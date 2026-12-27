import {zodResolver} from '@hookform/resolvers/zod';
import {AUTH_ERROR_MESSAGES, type TwoFactorSetup} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {type UseFormReturn, useForm, useWatch} from 'react-hook-form';
import {z} from 'zod';

import {StepMovement} from '@/components/core/step-movement';
import {PendingLabel} from '@/components/shared/pending-label';
import {GroupHeading} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';
import {AuthenticatorCodeInput} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {useCopy} from '@/hooks/use-copy';
import {useFocusRefusedField} from '@/hooks/use-focus-refused-field';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {errorCode} from '@/utils/api';
import {refuseField} from '@/utils/reauth';
import {saveFile} from '@/utils/save-file';

import {useEnableTwoFactor, useStartTwoFactorSetup} from '../../api/use-two-factor';
import {PasswordReauthForm} from '../password-reauth/password-reauth-form';
import {usePasswordReauthForm} from '../password-reauth/use-password-reauth-form';
import {SettingsFormActions} from '../settings-form-actions';
import {Step, Steps} from '../steps';
import {type FormFailure, useFormFailure} from '../use-form-failure';
import {useSettingsForm, useShowsOnce, useStepBack} from '../use-settings-form';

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
  const [backupCodes, setBackupCodes] = useState<string[]>();
  const setup = useStartTwoFactorSetup(setSetupData);
  const enable = useEnableTwoFactor(setBackupCodes);
  const form = useForm<EnableDto>({resolver: zodResolver(enableSchema), defaultValues: {code: ''}});
  const passwordForm = usePasswordReauthForm();
  const failure = useFormFailure(
    [ENABLE_FAILED, SETUP_EXPIRED, IS_ON],
    useWatch({control: form.control}),
    enableFailure,
  );
  const askPasswordAgain = () => {
    form.reset();
    setSetupData(undefined);
  };
  useStepBack(setupData && !backupCodes ? askPasswordAgain : undefined);
  useShowsOnce(backupCodes !== undefined);

  const submit = async ({code}: EnableDto) => {
    const reportFailure = failure.attempt();
    hold(true);
    try {
      await enable.mutateAsync({code});
    } catch (error) {
      const refusal = invalidCode(error);
      if (refusal) refuseField(form, 'code', AUTH_ERROR_MESSAGES[refusal]);
      else reportFailure(error);
    } finally {
      hold(false);
    }
  };

  const content = () => {
    if (backupCodes) return <BackupCodes codes={backupCodes} onDone={close} />;
    if (setupData)
      return (
        <AuthenticatorStep
          setupData={setupData}
          form={form}
          isPending={enable.isPending}
          failure={failure}
          onSubmit={submit}
          onCancel={close}
        />
      );
    return (
      <PasswordStep
        form={passwordForm}
        isPending={setup.isPending}
        onCancel={close}
        onSubmit={async ({password}) => {
          hold(true);
          try {
            await setup.mutateAsync({password});
          } finally {
            hold(false);
          }
          passwordForm.reset();
        }}
      />
    );
  };
  const place = [setupData, backupCodes].filter(Boolean).length;
  return (
    <StepMovement step={STEPS[place]} place={place}>
      {content()}
    </StepMovement>
  );
}

const STEPS = ['password', 'code', 'backup codes'];

const START_FAILED = "Couldn't start setting up two-factor authentication. Try again.";
const ENABLE_FAILED = "Couldn't turn on two-factor authentication. Try again.";
const SETUP_EXPIRED = AUTH_ERROR_MESSAGES.two_factor_setup_expired;
const IS_ON = `${AUTH_ERROR_MESSAGES.two_factor_already_on} Without backup codes, turn it off, then on again.`;

const isAlreadyOn = (error: unknown) => errorCode(error, ['two_factor_already_on']) !== undefined;
const startFailure = (error: unknown) => (isAlreadyOn(error) ? IS_ON : START_FAILED);
const enableFailure = (error: unknown) => {
  if (isAlreadyOn(error)) return IS_ON;
  return errorCode(error, ['two_factor_setup_expired']) ? SETUP_EXPIRED : ENABLE_FAILED;
};

const invalidCode = (error: unknown) => errorCode(error, ['two_factor_setup_code_invalid']);

function StepDescription({children}: {children: ReactNode}) {
  return <p className='text-body-small text-muted-foreground'>{children}</p>;
}

function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => ref.current?.focus(), []);
  return ref;
}

function PasswordStep({
  form,
  isPending,
  onSubmit,
  onCancel,
}: {
  form: ReturnType<typeof usePasswordReauthForm>;
  isPending: boolean;
  onSubmit: (values: {password: string}) => Promise<void>;
  onCancel: () => void;
}) {
  const failure = useFormFailure(
    [START_FAILED, IS_ON],
    useWatch({control: form.control}),
    startFailure,
  );
  return (
    <div className='grid gap-4'>
      <StepDescription>Enter your password to set up two-factor authentication.</StepDescription>
      <PasswordReauthForm
        form={form}
        id='two-factor-setup'
        submitLabel='Continue'
        pendingLabel='Checking…'
        isPending={isPending}
        onSubmit={onSubmit}
        failure={failure}
        layout='settings'
        onCancel={onCancel}
        asksForCode={false}
      />
    </div>
  );
}

function AuthenticatorStep({
  setupData,
  form,
  isPending,
  failure,
  onSubmit,
  onCancel,
}: {
  setupData: TwoFactorSetup;
  form: UseFormReturn<EnableDto>;
  isPending: boolean;
  failure: FormFailure;
  onSubmit: (values: EnableDto) => Promise<void>;
  onCancel: () => void;
}) {
  const first = useFocusOnMount<HTMLHeadingElement>();
  useFocusRefusedField(form, 'code', isPending);
  const isPhone = useIsMobile();
  const [qrShown, setQrShown] = useState(false);
  // ISO/IEC 18004: a QR code needs a light quiet zone 4 modules wide.
  const qrCode = (
    <QRCodeSVG
      value={setupData.otpauthUrl}
      size={176}
      marginSize={4}
      title='QR code for your authenticator app'
      className='block shrink-0 rounded-md'
      data-testid='two-factor-qr-code'
    />
  );
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className='grid gap-4' noValidate>
        <Steps aria-label='Setup steps' className='border-t-0 [&>li:first-child]:pt-1'>
          <Step number={1} title='Add Wisp to your authenticator app' titleRef={first}>
            {isPhone ? (
              <div className='space-y-4 pt-2'>
                <Button asChild variant='outline' className='w-full text-foreground'>
                  <a href={setupData.otpauthUrl}>Open authenticator app</a>
                </Button>
                <SetupKey label='Or enter this key in the app' secret={setupData.secret}>
                  <TextAction
                    type='button'
                    aria-expanded={qrShown}
                    onClick={() => setQrShown(!qrShown)}
                  >
                    {qrShown ? 'Hide QR code' : 'Show QR code'}
                  </TextAction>
                </SetupKey>
                {qrShown && qrCode}
              </div>
            ) : (
              <div className='flex items-center gap-6 pt-2'>
                {qrCode}
                <div className='min-w-0 space-y-4'>
                  <p>Scan the QR code with the app.</p>
                  <SetupKey label="Can't scan it? Enter this key" secret={setupData.secret} />
                </div>
              </div>
            )}
          </Step>
          <Step number={2} title='Enter the 6-digit code it shows'>
            <FormField
              control={form.control}
              name='code'
              render={({field}) => (
                <FormItem className='pt-2 text-foreground'>
                  <FormLabel htmlFor='two-factor-enable-code' className='sr-only'>
                    6-digit code
                  </FormLabel>
                  <FormControl>
                    <AuthenticatorCodeInput
                      {...field}
                      id='two-factor-enable-code'
                      disabled={isPending}
                      data-testid='two-factor-enable-code'
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </Step>
        </Steps>
        <SettingsFormActions failure={failure.inPlace}>
          <Button type='submit' disabled={isPending} data-testid='two-factor-enable-submit'>
            {isPending ? <PendingLabel>Turning on…</PendingLabel> : 'Turn on'}
          </Button>
          <Button type='button' variant='outline' disabled={isPending} onClick={onCancel}>
            Cancel
          </Button>
        </SettingsFormActions>
      </form>
    </Form>
  );
}

function SetupKey({
  label,
  secret,
  children,
}: {
  label: string;
  secret: string;
  children?: ReactNode;
}) {
  const {copy, copied, failed} = useCopy(secret);
  return (
    <div role='group' aria-label='Setup key'>
      <p>{label}</p>
      <p
        className='grid w-fit grid-cols-4 gap-x-2 pt-1 font-mono text-body text-foreground md:flex md:flex-wrap'
        data-testid='two-factor-secret'
      >
        {secret.match(/.{1,4}/g)!.map((part, index) => (
          <span key={index}>{part}</span>
        ))}
      </p>
      <div className='-ml-2 flex flex-wrap'>
        <TextAction type='button' onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy key'}
        </TextAction>
        {children}
      </div>
      {failed && (
        <Alert variant='destructive' role='alert'>
          <CircleAlert aria-hidden='true' />
          <AlertDescription>Couldn&apos;t copy. Select the key and copy it.</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

function BackupCodes({codes, onDone}: {codes: string[]; onDone: () => void}) {
  const text = codes.join('\n');
  const {copy, copied, failed} = useCopy(text);
  const heading = useFocusOnMount<HTMLHeadingElement>();

  const download = () =>
    saveFile(new Blob([`${text}\n`], {type: 'text/plain'}), 'wisp-backup-codes.txt');

  return (
    <section aria-labelledby='two-factor-backup-codes-title' className='grid gap-4'>
      <div>
        <h4
          id='two-factor-backup-codes-title'
          ref={heading}
          tabIndex={-1}
          className='pb-1 text-body font-medium outline-none'
        >
          Save your backup codes
        </h4>
        <StepDescription>
          Two-factor authentication is on. If you can&apos;t get to your authenticator app, each
          code logs you in once. You won&apos;t see them again.
        </StepDescription>
      </div>
      <div>
        <GroupHeading
          as='p'
          id='two-factor-backup-codes-label'
          title='Backup codes'
          action={
            <>
              <TextAction type='button' onClick={() => void copy()}>
                {copied ? 'Copied' : 'Copy codes'}
              </TextAction>
              <TextAction type='button' onClick={download}>
                Download
              </TextAction>
            </>
          }
        />
        <ul
          className='grid grid-cols-2 gap-x-6 gap-y-2 border-b border-border/60 py-4 font-mono text-body'
          aria-labelledby='two-factor-backup-codes-label'
          data-testid='two-factor-backup-codes'
        >
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
      </div>
      {failed && (
        <Alert variant='destructive' role='alert'>
          <CircleAlert aria-hidden='true' />
          <AlertDescription>Couldn&apos;t copy. Select the codes and copy them.</AlertDescription>
        </Alert>
      )}
      <SettingsFormActions>
        <Button onClick={onDone} data-testid='two-factor-backup-codes-done'>
          Done
        </Button>
      </SettingsFormActions>
    </section>
  );
}
