import {Button} from '@/components/ui/button';

import {AccountDeleteDialog} from './account-delete-dialog';

export function AccountDelete() {
  return (
    <div className='pt-6'>
      <AccountDeleteDialog>
        <Button
          id='setting-delete-account'
          variant='destructiveGhost'
          className='-ml-3'
          data-testid='delete-account-button'
        >
          Delete account
        </Button>
      </AccountDeleteDialog>
    </div>
  );
}
