import {zodResolver} from '@hookform/resolvers/zod';
import {TWO_FACTOR_ERROR_CODES} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {type UseFormReturn, useForm} from 'react-hook-form';
import {z} from 'zod';

import {PendingLabel} from '@/components/shared/pending-label';
import {GROUP_LINE, GROUP_TITLE} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';
import {AuthenticatorCodeInput} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {errorCode, wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';
import {TWO_FACTOR_INVALID_MESSAGE} from '@/utils/reauth';
import {saveFile} from '@/utils/save-file';

import {useEnableTwoFactor, useStartTwoFactorSetup} from '../../api/use-two-factor';
import {useCopy} from '../access-tokens/use-copy';
import {PasswordReauthForm} from '../password-reauth/password-reauth-form';
import {usePasswordReauthForm} from '../password-reauth/use-password-reauth-form';
import {SettingsFormActions} from '../settings-form';
import {Step, Steps} from '../steps';
import {useSettingsForm} from '../use-settings-form';

const enableSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});
type EnableDto = z.infer<typeof enableSchema>;

/**
 * Turning two-factor authentication on, inside Settings: password, then the app's code, then the backup codes. Each
 * opening asks for a new secret, and the backup codes leave memory when the form closes.
 */
export function TwoFactorSetupForm() {
  const {close, hold} = useSettingsForm();
  const setup = useStartTwoFactorSetup();
  const enable = useEnableTwoFactor();
  useEffect(() => () => hold(false), [hold]);
  const [backupCodes, setBackupCodes] = useState<string[]>();
  const form = useForm<EnableDto>({resolver: zodResolver(enableSchema), defaultValues: {code: ''}});
  const passwordForm = usePasswordReauthForm();

  const submit = async ({code}: EnableDto) => {
    // Leaving while turning on runs would drop the backup codes it returns, which are shown only once.
    hold(true);
    try {
      const {backupCodes: codes} = await enable.mutateAsync({code});
      setBackupCodes(codes);
    } catch (error) {
      if (isInvalidCode(error)) {
        form.setError('code', {message: TWO_FACTOR_INVALID_MESSAGE}, {shouldFocus: true});
      }
    } finally {
      hold(false);
    }
  };

  if (backupCodes) return <BackupCodes codes={backupCodes} onDone={close} />;
  if (!setup.data)
    return (
      <PasswordStep
        form={passwordForm}
        isPending={setup.isPending}
        onCancel={close}
        onSubmit={async ({password}) => {
          // A setup left running could replace the secret behind the code a retry shows.
          hold(true);
          try {
            await setup.mutateAsync({password});
          } finally {
            hold(false);
          }
          // The password is not needed again; drop it from the form.
          passwordForm.reset();
        }}
      />
    );
  return (
    <AuthenticatorStep
      setupData={setup.data}
      form={form}
      enable={enable}
      onSubmit={submit}
      onCancel={close}
    />
  );
}

const isInvalidCode = (error: unknown) =>
  errorCode(error, TWO_FACTOR_ERROR_CODES) === 'two_factor_invalid';

function StepDescription({children}: {children: ReactNode}) {
  return <p className='text-body-small text-muted-foreground'>{children}</p>;
}

/** A step that replaces the one before takes focus with its first line, since the control that moved it is gone. */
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
  return (
    <div className='grid gap-4'>
      <StepDescription>Enter your password to set up two-factor authentication.</StepDescription>
      <PasswordReauthForm
        form={form}
        id='two-factor-setup'
        passwordLabel='Your password'
        submitLabel='Continue'
        pendingLabel='Checking…'
        isPending={isPending}
        onSubmit={onSubmit}
        failure="Couldn't start setting up two-factor authentication. Try again."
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
  enable,
  onSubmit,
  onCancel,
}: {
  setupData: NonNullable<ReturnType<typeof useStartTwoFactorSetup>['data']>;
  form: UseFormReturn<EnableDto>;
  enable: ReturnType<typeof useEnableTwoFactor>;
  onSubmit: (values: EnableDto) => Promise<void>;
  onCancel: () => void;
}) {
  const first = useFocusOnMount<HTMLHeadingElement>();
  const isPhone = useIsMobile();
  const [qrShown, setQrShown] = useState(false);
  // Authenticator apps need a white quiet zone of 4 modules, in either theme.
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
              // A phone can't scan its own screen, so the app is opened or given the key, and the code waits for
              // an app on another device.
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
                      disabled={enable.isPending}
                      data-testid='two-factor-enable-code'
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </Step>
        </Steps>
        {enable.isError && !isInvalidCode(enable.error) && !wasToasted(enable.error) && (
          <Alert role='alert' variant='destructive'>
            <CircleAlert aria-hidden='true' />
            <AlertDescription>
              {enable.error.status === 400
                ? enable.error.message
                : "Couldn't turn on two-factor authentication. Try again."}
            </AlertDescription>
          </Alert>
        )}
        <SettingsFormActions>
          <Button type='submit' disabled={enable.isPending} data-testid='two-factor-enable-submit'>
            {enable.isPending ? <PendingLabel>Turning on…</PendingLabel> : 'Turn on'}
          </Button>
          <Button type='button' variant='outline' disabled={enable.isPending} onClick={onCancel}>
            Cancel
          </Button>
        </SettingsFormActions>
      </form>
    </Form>
  );
}

/** The secret in groups of four, easier to type; Copy gives it without the gaps. */
function SetupKey({
  label,
  secret,
  children,
}: {
  label: string;
  secret: string;
  /** More actions beside Copy. */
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
        <div className={GROUP_LINE}>
          <p aria-hidden='true' className={cn(GROUP_TITLE, 'flex-1 whitespace-nowrap')}>
            Backup codes
          </p>
          <div className='-my-1 -mr-2 flex max-sm:-my-3 pointer-coarse:-my-3'>
            <TextAction type='button' onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy codes'}
            </TextAction>
            <TextAction type='button' onClick={download}>
              Download
            </TextAction>
          </div>
        </div>
        <ul
          className='grid grid-cols-2 gap-x-6 gap-y-2 border-b border-border/60 py-4 font-mono text-body'
          aria-label='Backup codes'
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
