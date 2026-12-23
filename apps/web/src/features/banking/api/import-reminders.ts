import {queryOptions, useQuery} from '@tanstack/react-query';
import type {ImportReminderList} from '@wisp/contracts';

import {api} from '@/utils/api';

export const IMPORT_REMINDERS_KEY = ['import-reminders'] as const;

const importRemindersQueryOptions = queryOptions({
  queryKey: IMPORT_REMINDERS_KEY,
  queryFn: async () => (await api.get<ImportReminderList>('/import-reminders')).reminders,
});

export function useImportReminders({enabled = true} = {}) {
  return useQuery({...importRemindersQueryOptions, enabled});
}
