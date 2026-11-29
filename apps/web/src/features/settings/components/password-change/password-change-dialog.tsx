import {ReactElement, useState} from 'react';

import {DialogTitle} from '@/components/ui/dialog';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';

import {PasswordChangeForm} from './password-change-form';

/** `trigger` opens the dialog: the Settings row. */
export function PasswordChangeDialog({trigger}: {trigger: ReactElement}) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={setIsOpen}>
      <ResponsiveDialogTrigger asChild>{trigger}</ResponsiveDialogTrigger>
      <ResponsiveDialogContent dismiss='cancel' className='md:w-104'>
        <ResponsiveDialogHeader className='text-start'>
          <DialogTitle className='mb-1'>Change password</DialogTitle>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <PasswordChangeForm setIsOpen={setIsOpen} />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
