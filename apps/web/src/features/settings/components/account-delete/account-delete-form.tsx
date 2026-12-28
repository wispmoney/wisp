import {useDeleteAccount} from '../../api/use-delete-account';
import {ReauthForm} from '../reauth-form';

export function AccountDeleteForm() {
  const {deleteAccount, isPending} = useDeleteAccount();
  return (
    <ReauthForm
      negative
      line="This permanently deletes your Wisp account and all of its bank connections, bank accounts and transaction history. This can't be undone."
      failure="Couldn't delete your account. Try again."
      submit='Delete account'
      busyLabel='Deleting account…'
      action='delete'
      isPending={isPending}
      onSubmit={deleteAccount}
    />
  );
}
