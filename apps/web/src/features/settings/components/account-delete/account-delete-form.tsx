import {useDeleteAccount} from '../../api/use-delete-account';
import {ReauthForm} from '../reauth-form';

export function AccountDeleteForm() {
  const {deleteAccount, isPending} = useDeleteAccount();
  return (
    <ReauthForm
      negative
      intro="This deletes your Wisp account with all its banks, accounts and transactions. This can't be undone."
      failure="Couldn't delete your Wisp account. Try again."
      submit='Delete Wisp account'
      busyLabel='Deleting Wisp account…'
      action='delete'
      isPending={isPending}
      onSubmit={deleteAccount}
    />
  );
}
