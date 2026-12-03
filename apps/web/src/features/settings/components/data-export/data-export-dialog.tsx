import {isValidElement, useState} from 'react';

import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';

import {useStartDataExport} from '../../api/use-data-export';
import {PasswordReauthForm} from '../password-reauth/password-reauth-form';
import {usePasswordReauthForm} from '../password-reauth/use-password-reauth-form';

/** Asks for the password (and the two-factor code when it is on), then starts the export. */
export function DataExportDialog({children}: {children: React.ReactNode}) {
  const [isOpen, setIsOpen] = useState(false);
  const start = useStartDataExport();
  const form = usePasswordReauthForm();

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    // Don't keep a typed password or a stale error around in a closed dialog.
    if (!open) form.reset();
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
          <PasswordReauthForm
            form={form}
            id='data-export'
            submitLabel='Export'
            pendingLabel='Starting export…'
            testId='data-export-confirm'
            isPending={start.isPending}
            onSubmit={async (body) => {
              await start.mutateAsync(body);
              handleOpenChange(false);
            }}
            failure="Couldn't start the export. Try again."
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
