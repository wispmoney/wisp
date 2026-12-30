import {Button} from '@/components/core/button';

import {useOpenSettingsForm} from '../use-settings-form';

export function AccountDelete() {
  const openForm = useOpenSettingsForm();
  return (
    <Button
      variant='text'
      tone='negative'
      data-setting='delete-account'
      onClick={({currentTarget}) => openForm({form: 'delete-account'}, currentTarget)}
    >
      Delete Wisp account
    </Button>
  );
}
