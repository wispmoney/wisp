import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';

import {useDisableTwoFactor} from '../../api/use-two-factor';
import {PasswordReauthForm} from '../password-reauth/password-reauth-form';
import {usePasswordReauthForm} from '../password-reauth/use-password-reauth-form';

type TwoFactorDisableDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Give it a new `key` for each opening, so a typed password never outlives the dialog. */
export function TwoFactorDisableDialog({open, onOpenChange}: TwoFactorDisableDialogProps) {
  const disable = useDisableTwoFactor();
  const form = usePasswordReauthForm();

  const handleOpenChange = (nextOpen: boolean) => {
    if (disable.isPending) return;
    onOpenChange(nextOpen);
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent dismiss='cancel' className='md:w-104'>
        <ResponsiveDialogHeader className='text-start'>
          <ResponsiveDialogTitle>Turn off two-factor authentication</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Logging in will ask only for your password. Your backup codes stop working.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <PasswordReauthForm
          form={form}
          id='two-factor-disable'
          passwordLabel='Your password'
          submitLabel='Turn off'
          pendingLabel='Turning off…'
          testId='two-factor-disable-submit'
          isPending={disable.isPending}
          onSubmit={async (body) => {
            await disable.mutateAsync(body);
            onOpenChange(false);
          }}
          layout='dialog'
          bodyClassName='grid gap-4'
          // Turning it off clears the account's flag before the dialog has closed.
          asksForCode
        />
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
