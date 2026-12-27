import type {MouseEvent} from 'react';

import type {SettingsSearch} from '../../utils/settings-search';
import {useOpenSettingsForm} from '../use-settings-form';

export function useOpenCreateToken() {
  const openForm = useOpenSettingsForm();
  return (event: MouseEvent<HTMLElement>, expiresInDays?: SettingsSearch['days']) =>
    openForm({form: 'new-token', days: expiresInDays}, event.currentTarget);
}
