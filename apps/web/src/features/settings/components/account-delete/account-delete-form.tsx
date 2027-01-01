import {LayerIntro} from '@/components/core/layer-intro';
import {useIsDemo} from '@/hooks/use-current-account';

import {useDeleteAccount} from '../../api/use-delete-account';
import {FormButtons} from '../form-buttons';
import {ReauthForm} from '../reauth-form';
import {SettingsForm} from '../settings-form';
import {useFormFailure} from '../use-form-failure';

const FAILED = "Couldn't delete your Wisp account. Try again.";
const DELETE = {
  submit: 'Delete Wisp account',
  busyLabel: 'Deleting Wisp account…',
  action: 'delete',
  negative: true,
} as const;

export function AccountDeleteForm() {
  const {deleteAccount, isPending} = useDeleteAccount();
  if (useIsDemo()) return <DemoDeleteForm />;
  return (
    <ReauthForm
      intro="This deletes your Wisp account with all its banks, accounts and transactions. This can't be undone."
      failure={FAILED}
      isPending={isPending}
      onSubmit={deleteAccount}
      {...DELETE}
    />
  );
}

function DemoDeleteForm() {
  const {deleteAccount, isPending} = useDeleteAccount();
  const failure = useFormFailure(FAILED, undefined);
  return (
    <SettingsForm
      onSubmit={(event) => {
        event.preventDefault();
        void deleteAccount(undefined).catch(failure.attempt());
      }}
    >
      <LayerIntro>
        This deletes the demo with everything you changed in it. This can&apos;t be undone.
      </LayerIntro>
      <FormButtons failure={failure.inPlace} busy={isPending} {...DELETE} />
    </SettingsForm>
  );
}
