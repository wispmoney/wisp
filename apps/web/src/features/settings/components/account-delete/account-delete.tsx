import {Button} from '@/components/ui/button';

import {AccountDeleteDialog} from './account-delete-dialog';

export function AccountDelete() {
  return (
    <AccountDeleteDialog>
      <Button variant='destructiveGhost' className='-ml-3' data-testid='delete-account-button'>
        Delete account
      </Button>
    </AccountDeleteDialog>
  );
}
