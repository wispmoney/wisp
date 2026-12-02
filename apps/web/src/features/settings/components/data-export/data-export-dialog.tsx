import {zodResolver} from '@hookform/resolvers/zod';
import {isValidElement, useState} from 'react';
import {useForm} from 'react-hook-form';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoStepCodeField} from '@/components/shared/two-step-code-field';
import {Button} from '@/components/ui/button';
import {Form, FormField} from '@/components/ui/form';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {useTwoStepEnabled} from '@/hooks/use-current-account';
import {HttpError, wasToasted} from '@/utils/api';
import {reauthFailure, twoStepCodeOrNothing} from '@/utils/reauth';

import {useStartDataExport} from '../../api/use-data-export';
import {DataExportDto, dataExportDtoSchema} from '../../types/data-export.dto';

/** Asks for the password (and the two-step code when it is on), then starts the export. */
export function DataExportDialog({children}: {children: React.ReactNode}) {
  const [isOpen, setIsOpen] = useState(false);
  const start = useStartDataExport();
  const twoStepEnabled = useTwoStepEnabled();

  const form = useForm<DataExportDto>({
    resolver: zodResolver(dataExportDtoSchema),
    mode: 'onSubmit',
    defaultValues: {password: ''},
  });

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    // Don't keep a typed password or a stale error around in a closed dialog.
    if (!open) form.reset();
  };

  const onSubmit = async ({password, twoStepCode}: DataExportDto) => {
    await start
      .mutateAsync({password, ...twoStepCodeOrNothing(twoStepCode)})
      .then(() => handleOpenChange(false))
      .catch((error: HttpError) => {
        const failure = reauthFailure(error);
        if (failure) form.setError(failure.field, {message: failure.message}, {shouldFocus: true});
        else if (!wasToasted(error))
          form.setError('root', {message: "Couldn't start the export. Try again."});
      });
  };

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={handleOpenChange}>
      <ResponsiveDialogTrigger asChild>
        {isValidElement(children) ? children : null}
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent dismiss='cancel' className='md:w-104'>
        <ResponsiveDialogHeader className='text-start'>
          <ResponsiveDialogTitle>Export all data</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            You get a zip with your transactions as a CSV you can import again, and everything else
            in your account as JSON. We email you when it&apos;s ready.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <Form {...form}>
            <form
              className='grid items-start gap-4'
              onSubmit={form.handleSubmit(onSubmit)}
              noValidate
            >
              <FormField
                control={form.control}
                name='password'
                render={({field, fieldState}) => (
                  <PasswordInputField<DataExportDto, 'password'>
                    field={field}
                    fieldState={fieldState}
                    label='Enter your password to confirm'
                    id='data-export-password'
                    autoComplete='current-password'
                    disabled={start.isPending}
                  />
                )}
              />
              {twoStepEnabled && (
                <TwoStepCodeField<DataExportDto>
                  control={form.control}
                  name='twoStepCode'
                  id='data-export-two-step-code'
                  disabled={start.isPending}
                />
              )}
              {form.formState.errors.root && (
                <p role='alert' className='text-body-small text-destructive'>
                  {form.formState.errors.root.message}
                </p>
              )}
              <div className='mt-2 flex flex-col justify-end gap-4 pb-4 md:flex-row md:pb-0'>
                <Button
                  type='submit'
                  disabled={start.isPending}
                  className='order-1 md:order-2'
                  data-testid='data-export-confirm'
                >
                  {start.isPending ? <PendingLabel>Starting export…</PendingLabel> : 'Export'}
                </Button>
                <ResponsiveDialogClose asChild className='order-2 md:order-1'>
                  <Button variant='outline' type='button'>
                    Cancel
                  </Button>
                </ResponsiveDialogClose>
              </div>
            </form>
          </Form>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
