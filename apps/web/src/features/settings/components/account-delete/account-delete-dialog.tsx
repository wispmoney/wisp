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

import {useDeleteAccount} from '../../api/use-delete-account';
import {PasswordReauthForm} from '../password-reauth/password-reauth-form';
import {usePasswordReauthForm} from '../password-reauth/use-password-reauth-form';

type AccountDeleteDialogProps = {
  children: React.ReactNode;
};

export function AccountDeleteDialog({children}: AccountDeleteDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const {deleteAccount, isPending} = useDeleteAccount();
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
          <ResponsiveDialogTitle>Delete account</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            This permanently deletes your Wisp account and all of its bank connections, bank
            accounts and transaction history. This can&apos;t be undone.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <PasswordReauthForm
            form={form}
            id='delete-account'
            submitLabel='Delete account'
            pendingLabel='Deleting account…'
            destructive
            testId='delete-account-confirm'
            isPending={isPending}
            onSubmit={async (body) => {
              await deleteAccount(body);
              setIsOpen(false);
            }}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
