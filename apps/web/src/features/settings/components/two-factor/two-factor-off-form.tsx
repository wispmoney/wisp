import {useDisableTwoFactor} from '../../api/use-two-factor';
import {ReauthForm} from '../reauth-form';
import {useSettingsForm} from '../use-settings-form';

export function TwoFactorOffForm() {
  const {close} = useSettingsForm();
  const disable = useDisableTwoFactor();
  return (
    <ReauthForm
      staysWhileBusy
      intro='Logging in will ask only for your password. Your backup codes stop working.'
      failure="Couldn't turn off two-factor authentication. Try again."
      submit='Turn off'
      busyLabel='Turning off…'
      isPending={disable.isPending}
      onSubmit={async (body) => {
        await disable.mutateAsync(body);
        close();
      }}
    />
  );
}
