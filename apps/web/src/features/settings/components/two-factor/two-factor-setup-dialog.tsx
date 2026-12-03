import {zodResolver} from '@hookform/resolvers/zod';
import {Check, CircleAlert, Copy, Download} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import {useState} from 'react';
import {useForm} from 'react-hook-form';
import {z} from 'zod';

import {PendingLabel} from '@/components/shared/pending-label';
import {AuthenticatorCodeInput} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {PasswordInputField} from '@/components/ui/password-input-field';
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
import {passwordSchema} from '@/types/validation';
import {HttpError, wasToasted} from '@/utils/api';
import {TWO_FACTOR_INVALID_MESSAGE, reauthFailure} from '@/utils/reauth';

import {useEnableTwoFactor, useStartTwoFactorSetup} from '../../api/use-two-factor';
import {CopyField} from '../access-tokens/copy-field';
import {useCopy} from '../access-tokens/use-copy';

const enableSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});
type EnableDto = z.infer<typeof enableSchema>;

const passwordStepSchema = z.object({password: passwordSchema()});
type PasswordStepDto = z.infer<typeof passwordStepSchema>;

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
  const passwordForm = useForm<PasswordStepDto>({
    resolver: zodResolver(passwordStepSchema),
    defaultValues: {password: ''},
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (enable.isPending || setup.isPending) return;
    onOpenChange(nextOpen);
  };

  const confirmPassword = async ({password}: PasswordStepDto) => {
    try {
      await setup.mutateAsync({password});
      // The password is not needed again; drop it from the form.
      passwordForm.reset();
    } catch (error) {
      const failure = error instanceof HttpError ? reauthFailure(error) : null;
      if (failure)
        passwordForm.setError('password', {message: failure.message}, {shouldFocus: true});
    }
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

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent dismiss='cancel' className='md:max-w-md'>
        {backupCodes ? (
          <BackupCodes codes={backupCodes} />
        ) : !setup.data ? (
          <>
            <ResponsiveDialogHeader className='text-start'>
              <ResponsiveDialogTitle>Turn on two-factor authentication</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                Enter your password to set up two-factor authentication.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <Form {...passwordForm}>
              <form
                onSubmit={passwordForm.handleSubmit(confirmPassword)}
                className='grid gap-4'
                noValidate
              >
                <ResponsiveDialogBody className='space-y-5'>
                  <FormField
                    control={passwordForm.control}
                    name='password'
                    render={({field, fieldState}) => (
                      <PasswordInputField<PasswordStepDto, 'password'>
                        field={field}
                        fieldState={fieldState}
                        label='Your password'
                        id='two-factor-setup-password'
                        autoComplete='current-password'
                        disabled={setup.isPending}
                      />
                    )}
                  />
                  {setup.isError && !reauthFailure(setup.error) && !wasToasted(setup.error) && (
                    <Alert role='alert' variant='destructive'>
                      <CircleAlert aria-hidden='true' />
                      <AlertDescription className='text-foreground'>
                        Couldn&apos;t start setting up two-factor authentication. Try again.
                      </AlertDescription>
                    </Alert>
                  )}
                </ResponsiveDialogBody>
                <ResponsiveDialogFooter className='gap-2'>
                  <Button
                    type='submit'
                    disabled={setup.isPending}
                    className='max-sm:h-11 md:order-2'
                  >
                    {setup.isPending ? <PendingLabel>Checking…</PendingLabel> : 'Continue'}
                  </Button>
                  <ResponsiveDialogClose asChild>
                    <Button
                      type='button'
                      variant='outline'
                      disabled={setup.isPending}
                      className='max-sm:h-11 md:order-1'
                    >
                      Cancel
                    </Button>
                  </ResponsiveDialogClose>
                </ResponsiveDialogFooter>
              </form>
            </Form>
          </>
        ) : (
          <>
            <ResponsiveDialogHeader className='text-start'>
              <ResponsiveDialogTitle>Turn on two-factor authentication</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                Scan the QR code with an authenticator app, then enter the 6-digit code it shows.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(submit)} className='grid gap-4' noValidate>
                <ResponsiveDialogBody className='min-w-0 space-y-5'>
                  {/* Authenticator apps need a white quiet zone of 4 modules, in either theme. */}
                  <QRCodeSVG
                    value={setup.data.otpauthUrl}
                    size={200}
                    marginSize={4}
                    title='QR code for your authenticator app'
                    className='mx-auto block rounded-md'
                    data-testid='two-factor-qr-code'
                  />
                  <CopyField
                    id='two-factor-secret'
                    label="Can't scan it? Enter this key in the app"
                    value={setup.data.secret}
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
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

const isInvalidCode = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'two_factor_invalid';

function BackupCodes({codes}: {codes: string[]}) {
  const text = codes.join('\n');
  const {copy, copied, failed} = useCopy(text);

  const download = () => {
    const url = URL.createObjectURL(new Blob([`${text}\n`], {type: 'text/plain'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'wisp-backup-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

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
