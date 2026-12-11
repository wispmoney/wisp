import {zodResolver} from '@hookform/resolvers/zod';
import {TWO_FACTOR_ERROR_CODES} from '@wisp/contracts';
import {Check, CircleAlert, Copy, Download} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {type UseFormReturn, useForm} from 'react-hook-form';
import {z} from 'zod';

import {PendingLabel} from '@/components/shared/pending-label';
import {AuthenticatorCodeInput} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {errorCode, wasToasted} from '@/utils/api';
import {TWO_FACTOR_INVALID_MESSAGE} from '@/utils/reauth';
import {saveFile} from '@/utils/save-file';

import {useEnableTwoFactor, useStartTwoFactorSetup} from '../../api/use-two-factor';
import {CopyField} from '../access-tokens/copy-field';
import {useCopy} from '../access-tokens/use-copy';
import {PasswordReauthForm} from '../password-reauth/password-reauth-form';
import {usePasswordReauthForm} from '../password-reauth/use-password-reauth-form';
import {SettingsFormActions} from '../settings-form';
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
  const first = useFocusOnMount<HTMLParagraphElement>();
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className='grid gap-4' noValidate>
        <div className='max-w-md min-w-0 space-y-5'>
          <p
            ref={first}
            tabIndex={-1}
            className='text-body-small text-muted-foreground outline-none'
          >
            Scan the QR code with an authenticator app, then enter the 6-digit code it shows.
          </p>
          {/* Authenticator apps need a white quiet zone of 4 modules, in either theme. */}
          <QRCodeSVG
            value={setupData.otpauthUrl}
            size={200}
            marginSize={4}
            title='QR code for your authenticator app'
            className='block rounded-md'
            data-testid='two-factor-qr-code'
          />
          <CopyField
            id='two-factor-secret'
            label="Can't scan it? Enter this key in the app"
            value={setupData.secret}
            copyLabel='Copy key'
            errorMessage="Couldn't copy. Select the key and copy it."
          />
          <FormField
            control={form.control}
            name='code'
            render={({field}) => (
              <FormItem>
                <FormLabel htmlFor='two-factor-enable-code'>6-digit code</FormLabel>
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
        </div>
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

function BackupCodes({codes, onDone}: {codes: string[]; onDone: () => void}) {
  const text = codes.join('\n');
  const {copy, copied, failed} = useCopy(text);
  const heading = useFocusOnMount<HTMLHeadingElement>();

  const download = () =>
    saveFile(new Blob([`${text}\n`], {type: 'text/plain'}), 'wisp-backup-codes.txt');

  return (
    <section aria-labelledby='two-factor-backup-codes-title' className='grid max-w-md gap-4'>
      <div>
        <h4
          id='two-factor-backup-codes-title'
          ref={heading}
          tabIndex={-1}
          className='text-body font-medium outline-none'
        >
          Save your backup codes
        </h4>
        <StepDescription>
          Two-factor authentication is on. If you can&apos;t get to your authenticator app, each
          code logs you in once. You won&apos;t see them again.
        </StepDescription>
      </div>
      <ul
        className='grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border bg-background px-4 py-3 font-mono text-body'
        aria-label='Backup codes'
        data-testid='two-factor-backup-codes'
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className='flex flex-wrap gap-2'>
        <Button type='button' variant='outline' onClick={() => void copy()}>
          {copied ? (
            <Check className='size-4 text-success' aria-hidden='true' />
          ) : (
            <Copy className='size-4' aria-hidden='true' />
          )}
          {copied ? 'Copied' : 'Copy codes'}
        </Button>
        <Button type='button' variant='outline' onClick={download}>
          <Download className='size-4' aria-hidden='true' />
          Download
        </Button>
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
