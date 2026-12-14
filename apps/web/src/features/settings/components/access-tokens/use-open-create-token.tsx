import type {MouseEvent} from 'react';

import type {TokenLifetime} from '../../types/create-personal-access-token.dto';
import {useSettingsForm} from '../use-settings-form';
import {CreateTokenForm} from './create-token-form';

/** Opens New access token inside Settings, starting at `expiresInDays` (90 days when left out). */
export function useOpenCreateToken() {
  const form = useSettingsForm();
  return (event: MouseEvent<HTMLElement>, expiresInDays?: TokenLifetime) =>
    form.open(
      {
        title: 'New access token',
        content: <CreateTokenForm defaultExpiresInDays={expiresInDays} />,
      },
      event.currentTarget,
    );
}
