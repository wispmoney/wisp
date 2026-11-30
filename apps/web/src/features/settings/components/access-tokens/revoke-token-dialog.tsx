import type {PersonalAccessToken} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {useRef, useState} from 'react';
import {toast} from 'sonner';

import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {wasToasted} from '@/utils/api';

import {useRevokePersonalAccessToken} from '../../api/use-personal-access-tokens';
import {DetailAction} from '../detail-sheet';

/** The token sheet's Revoke button and its confirmation: a client using the token loses access for good. */
export function RevokeTokenDialog({token}: {token: PersonalAccessToken}) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const changeOpen = (nextOpen: boolean) => {
    openRef.current = nextOpen;
    setOpen(nextOpen);
  };
  const revoke = useRevokePersonalAccessToken();
  const confirm = async () => {
    try {
      await revoke.mutateAsync(token.id);
      changeOpen(false);
    } catch (error) {
      // The token stays listed. An open confirmation shows the failure itself; a closed one toasts it.
      if (!openRef.current && !wasToasted(error))
        toast.error("Couldn't revoke the token. Try again.");
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!revoke.isPending) revoke.reset();
        changeOpen(nextOpen);
      }}
    >
      <ResponsiveDialogTrigger asChild>
        <DetailAction aria-label={`Revoke ${token.name}`}>Revoke token</DetailAction>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent dismiss='cancel' className='md:max-w-132'>
        <ResponsiveDialogHeader className='text-start'>
          <ResponsiveDialogTitle>Revoke access token</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Revoke <span className='wrap-anywhere text-foreground'>{token.name}</span>? Any tool
            using this token will lose access immediately.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        {revoke.isError && !wasToasted(revoke.error) && (
          <ResponsiveDialogBody>
            <Alert role='alert' variant='destructive'>
              <CircleAlert aria-hidden='true' />
              <AlertDescription className='text-foreground'>
                Couldn&apos;t revoke the token. Try again.
              </AlertDescription>
            </Alert>
          </ResponsiveDialogBody>
        )}
        <ResponsiveDialogFooter className='gap-2'>
          <Button
            variant='destructive'
            disabled={revoke.isPending}
            onClick={() => void confirm()}
            className='order-1 max-sm:h-11 md:order-2'
          >
            {revoke.isPending ? 'Revoking…' : 'Revoke token'}
          </Button>
          <ResponsiveDialogClose asChild>
            <Button variant='outline' className='order-2 max-sm:h-11 md:order-1'>
              {revoke.isPending ? 'Close' : 'Cancel'}
            </Button>
          </ResponsiveDialogClose>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
