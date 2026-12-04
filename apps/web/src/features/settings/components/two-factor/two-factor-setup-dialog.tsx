import {zodResolver} from '@hookform/resolvers/zod';
import {TWO_FACTOR_ERROR_CODES} from '@wisp/contracts';
import {Check, CircleAlert, Copy, Download} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import {useState} from 'react';
import {type UseFormReturn, useForm} from 'react-hook-form';
import {z} from 'zod';

import {PendingLabel} from '@/components/shared/pending-label';
import {AuthenticatorCodeInput} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {errorCode, wasToasted} from '@/utils/api';
import {TWO_FACTOR_INVALID_MESSAGE} from '@/utils/reauth';
import {saveFile} from '@/utils/save-file';

import {useEnableTwoFactor, useStartTwoFactorSetup} from '../../api/use-two-factor';
import {CopyField} from '../access-tokens/copy-field';
import {useCopy} from '../access-tokens/use-copy';
import {PasswordReauthForm} from '../password-reauth/password-reauth-form';
import {usePasswordReauthForm} from '../password-reauth/use-password-reauth-form';

const enableSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});
type EnableDto = z.infer<typeof enableSchema>;

type TwoFactorSetupDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Give it a new `key` for each opening: each one asks for a new secret, and the backup codes leave memory on the next
 * open or unmount.
 */
export function TwoFactorSetupDialog({open, onOpenChange}: TwoFactorSetupDialogProps) {
  const setup = useStartTwoFactorSetup();
  const enable = useEnableTwoFactor();
  const [backupCodes, setBackupCodes] = useState<string[]>();
  const form = useForm<EnableDto>({resolver: zodResolver(enableSchema), defaultValues: {code: ''}});
  const passwordForm = usePasswordReauthForm();

  const handleOpenChange = (nextOpen: boolean) => {
    if (enable.isPending || setup.isPending) return;
    onOpenChange(nextOpen);
  };

  const submit = async ({code}: EnableDto) => {
    try {
      const {backupCodes: codes} = await enable.mutateAsync({code});
      setBackupCodes(codes);
    } catch (error) {
      if (isInvalidCode(error)) {
        form.setError('code', {message: TWO_FACTOR_INVALID_MESSAGE}, {shouldFocus: true});
      }
    }
  };

  const dialogStep = () => {
    if (backupCodes) return <BackupCodes codes={backupCodes} />;
    if (!setup.data)
      return (
        <PasswordStep
          form={passwordForm}
          isPending={setup.isPending}
          onSubmit={async ({password}) => {
            await setup.mutateAsync({password});
            // The password is not needed again; drop it from the form.
            passwordForm.reset();
          }}
        />
      );
    return (
      <AuthenticatorStep setupData={setup.data} form={form} enable={enable} onSubmit={submit} />
    );
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent dismiss='cancel' className='md:max-w-md'>
        {dialogStep()}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

const isInvalidCode = (error: unknown) =>
  errorCode(error, TWO_FACTOR_ERROR_CODES) === 'two_factor_invalid';

function PasswordStep({
  form,
  isPending,
  onSubmit,
}: {
  form: ReturnType<typeof usePasswordReauthForm>;
  isPending: boolean;
  onSubmit: (values: {password: string}) => Promise<void>;
}) {
  return (
    <>
      <ResponsiveDialogHeader className='text-start'>
        <ResponsiveDialogTitle>Turn on two-factor authentication</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          Enter your password to set up two-factor authentication.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <PasswordReauthForm
        form={form}
        id='two-factor-setup'
        passwordLabel='Your password'
        submitLabel='Continue'
        pendingLabel='Checking…'
        isPending={isPending}
        onSubmit={onSubmit}
        failure="Couldn't start setting up two-factor authentication. Try again."
        layout='dialog'
        bodyClassName='space-y-5'
        asksForCode={false}
      />
    </>
  );
}

function AuthenticatorStep({
  setupData,
  form,
  enable,
  onSubmit,
}: {
  setupData: NonNullable<ReturnType<typeof useStartTwoFactorSetup>['data']>;
  form: UseFormReturn<EnableDto>;
  enable: ReturnType<typeof useEnableTwoFactor>;
  onSubmit: (values: EnableDto) => Promise<void>;
}) {
  return (
    <>
      <ResponsiveDialogHeader className='text-start'>
        <ResponsiveDialogTitle>Turn on two-factor authentication</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          Scan the QR code with an authenticator app, then enter the 6-digit code it shows.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className='grid gap-4' noValidate>
          <ResponsiveDialogBody className='min-w-0 space-y-5'>
            {/* Authenticator apps need a white quiet zone of 4 modules, in either theme. */}
            <QRCodeSVG
              value={setupData.otpauthUrl}
              size={200}
              marginSize={4}
              title='QR code for your authenticator app'
              className='mx-auto block rounded-md'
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
                <AlertDescription className='text-foreground'>
                  {enable.error.status === 400
                    ? enable.error.message
                    : "Couldn't turn on two-factor authentication. Try again."}
                </AlertDescription>
              </Alert>
            )}
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter className='gap-2'>
            <Button
              type='submit'
              disabled={enable.isPending}
              className='max-sm:h-11 md:order-2'
              data-testid='two-factor-enable-submit'
            >
              {enable.isPending ? <PendingLabel>Turning on…</PendingLabel> : 'Turn on'}
            </Button>
            <ResponsiveDialogClose asChild>
              <Button
                type='button'
                variant='outline'
                disabled={enable.isPending}
                className='max-sm:h-11 md:order-1'
              >
                Cancel
              </Button>
            </ResponsiveDialogClose>
          </ResponsiveDialogFooter>
        </form>
      </Form>
    </>
  );
}

function BackupCodes({codes}: {codes: string[]}) {
  const text = codes.join('\n');
  const {copy, copied, failed} = useCopy(text);

  const download = () =>
    saveFile(new Blob([`${text}\n`], {type: 'text/plain'}), 'wisp-backup-codes.txt');

  return (
    <>
      <ResponsiveDialogHeader className='text-start'>
        <ResponsiveDialogTitle>Save your backup codes</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          Two-factor authentication is on. If you can&apos;t get to your authenticator app, each
          code logs you in once. You won&apos;t see them again.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className='space-y-4'>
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
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <ResponsiveDialogClose asChild>
          <Button className='max-sm:h-11' data-testid='two-factor-backup-codes-done'>
            Done
          </Button>
        </ResponsiveDialogClose>
      </ResponsiveDialogFooter>
    </>
  );
}
