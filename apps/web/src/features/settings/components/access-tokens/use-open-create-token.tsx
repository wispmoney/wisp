import type {MouseEvent} from 'react';

import type {SettingsSearch} from '../../utils/settings-search';
import {useSettingsForm} from '../use-settings-form';

export function useOpenCreateToken() {
  const form = useSettingsForm();
  return (event: MouseEvent<HTMLElement>, expiresInDays?: SettingsSearch['days']) =>
    form.open({form: 'new-token', days: expiresInDays}, event.currentTarget);
}
