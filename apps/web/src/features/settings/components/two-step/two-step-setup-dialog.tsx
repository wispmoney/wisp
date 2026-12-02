import {zodResolver} from '@hookform/resolvers/zod';
import {Check, CircleAlert, Copy, Download} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import {useEffect, useState} from 'react';
import {useForm} from 'react-hook-form';
import {z} from 'zod';

import {PendingLabel} from '@/components/shared/pending-label';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {Input} from '@/components/ui/input';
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
import {Skeleton} from '@/components/ui/skeleton';
import {wasToasted} from '@/utils/api';
import {TWO_STEP_INVALID_MESSAGE} from '@/utils/reauth';

import {useEnableTwoStep, useStartTwoStepSetup} from '../../api/use-two-step';
import {CopyField} from '../access-tokens/copy-field';
import {useCopy} from '../access-tokens/use-copy';

const enableSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});
type EnableDto = z.infer<typeof enableSchema>;

type TwoStepSetupDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Give it a new `key` for each opening: each one asks for a new secret, and the backup codes leave memory on the next
 * open or unmount.
 */
export function TwoStepSetupDialog({open, onOpenChange}: TwoStepSetupDialogProps) {
  const setup = useStartTwoStepSetup();
  const enable = useEnableTwoStep();
  const [backupCodes, setBackupCodes] = useState<string[]>();
  const form = useForm<EnableDto>({resolver: zodResolver(enableSchema), defaultValues: {code: ''}});
  const {mutate: startSetup} = setup;

  useEffect(() => {
    if (open) startSetup();
  }, [open, startSetup]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (enable.isPending) return;
    onOpenChange(nextOpen);
  };

  const submit = async ({code}: EnableDto) => {
    try {
      const {backupCodes: codes} = await enable.mutateAsync({code});
      setBackupCodes(codes);
    } catch (error) {
      if (isInvalidCode(error)) {
        form.setError('code', {message: TWO_STEP_INVALID_MESSAGE}, {shouldFocus: true});
      }
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent dismiss='cancel' className='md:max-w-md'>
        {backupCodes ? (
          <BackupCodes codes={backupCodes} />
        ) : (
          <>
            <ResponsiveDialogHeader className='text-start'>
              <ResponsiveDialogTitle>Turn on two-step login</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                Scan the QR code with an authenticator app, then enter the 6-digit code it shows.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(submit)} className='grid gap-4' noValidate>
                <ResponsiveDialogBody className='space-y-5'>
                  {setup.data ? (
                    <>
                      {/* Authenticator apps read dark modules on a light field, so the code keeps white in dark mode. */}
                      <div className='bg-white mx-auto w-fit rounded-md border p-3'>
                        <QRCodeSVG
                          value={setup.data.otpauthUrl}
                          size={176}
                          title='QR code for your authenticator app'
                          data-testid='two-step-qr-code'
                        />
                      </div>
                      <CopyField
                        id='two-step-secret'
                        label="Can't scan it? Enter this key in the app"
                        value={setup.data.secret}
                        copyLabel='Copy key'
                        errorMessage="Couldn't copy. Select the key and copy it."
                      />
                    </>
                  ) : setup.isError ? (
                    <Alert role='alert' variant='destructive'>
                      <CircleAlert aria-hidden='true' />
                      <AlertDescription className='text-foreground'>
                        Couldn&apos;t start two-step login.
                        <Button
                          type='button'
                          variant='link'
                          className='h-fit p-0 pl-1'
                          onClick={() => startSetup()}
                        >
                          Try again
                        </Button>
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Skeleton className='mx-auto size-50 rounded-md' />
                  )}
                  <FormField
                    control={form.control}
                    name='code'
                    render={({field}) => (
                      <FormItem>
                        <FormLabel htmlFor='two-step-enable-code'>6-digit code</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            id='two-step-enable-code'
                            inputMode='numeric'
                            autoComplete='one-time-code'
                            disabled={!setup.data || enable.isPending}
                            data-testid='two-step-enable-code'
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
                          : "Couldn't turn on two-step login. Try again."}
                      </AlertDescription>
                    </Alert>
                  )}
                </ResponsiveDialogBody>
                <ResponsiveDialogFooter className='gap-2'>
                  <Button
                    type='submit'
                    disabled={!setup.data || enable.isPending}
                    className='max-sm:h-11 md:order-2'
                    data-testid='two-step-enable-submit'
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
  error.code === 'two_step_invalid';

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
          Two-step login is on. If you lose your phone, each code logs you in once. You won&apos;t
          see them again.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className='space-y-4'>
        <ul
          className='grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border bg-background px-4 py-3 font-mono text-body'
          aria-label='Backup codes'
          data-testid='two-step-backup-codes'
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
          <Button className='max-sm:h-11' data-testid='two-step-backup-codes-done'>
            Done
          </Button>
        </ResponsiveDialogClose>
      </ResponsiveDialogFooter>
    </>
  );
}
