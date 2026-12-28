import {
  queryOptions,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {ImportReminder, ImportReminderList, ImportReminderUpdate} from '@wisp/contracts';
import {useCallback} from 'react';

import {api} from '@/utils/api';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

export const IMPORT_REMINDERS_KEY = ['import-reminders'] as const;
const SAVE_KEY = ['import-reminders', 'save'] as const;
const LIST = {queryKey: IMPORT_REMINDERS_KEY, exact: true} as const;

export type ReminderSave = {
  bankAccountIds: string[];
  day: number | null;
  isNewDay?: boolean;
};

const importRemindersQueryOptions = queryOptions({
  queryKey: IMPORT_REMINDERS_KEY,
  queryFn: async () => (await api.get<ImportReminderList>('/import-reminders')).reminders,
});

const whileSaving = (
  reminder: ImportReminder,
  {bankAccountIds, day}: ReminderSave,
): ImportReminder =>
  bankAccountIds.includes(reminder.bankAccountId)
    ? {...reminder, day, nextEmailDate: null, paused: reminder.paused && day !== null}
    : reminder;

export function useReminderSave() {
  const [save] = useMutationState({
    filters: {mutationKey: SAVE_KEY, status: 'pending'},
    select: ({state}) => state.variables as ReminderSave,
  });
  return save as ReminderSave | undefined;
}

export function useImportReminders({enabled = true} = {}) {
  const save = useReminderSave();
  const select = useCallback(
    (stored: ImportReminder[]) =>
      save ? stored.map((reminder) => whileSaving(reminder, save)) : stored,
    [save],
  );
  return useQuery({...importRemindersQueryOptions, enabled, select});
}

export function useUpdateImportReminders() {
  const queryClient = useQueryClient();
  const store = async (known: Map<string, Partial<ImportReminder>>) => {
    const read = queryClient.getQueryState(IMPORT_REMINDERS_KEY);
    const isUnread = read?.status === 'error' || read?.fetchStatus !== 'idle';
    await queryClient.cancelQueries(LIST);
    queryClient.setQueryData<ImportReminder[]>(IMPORT_REMINDERS_KEY, (reminders) =>
      reminders?.map((reminder) => ({...reminder, ...known.get(reminder.bankAccountId)})),
    );
    return isUnread;
  };
  return useMutation({
    mutationKey: SAVE_KEY,
    scope: {id: 'import-reminders'},
    meta: {savesChange: true},
    mutationFn: async ({bankAccountIds, day}: ReminderSave) => {
      const known = new Map<string, Partial<ImportReminder>>();
      const refusals: unknown[] = [];
      const saveOne = async (id: string) => {
        try {
          const update: ImportReminderUpdate = {day};
          const path = `/import-reminders/${id}`;
          known.set(id, await api.put<ImportReminder>(path, update, {failsInPlace: true}));
        } catch (error) {
          refusals.push(error);
          if (isUnconfirmed(error)) known.set(id, {nextEmailDate: null});
        }
      };
      await Promise.all(bankAccountIds.map(saveOne));
      const isUnread = await store(known);
      if (isUnread || refusals.length > 0) void queryClient.invalidateQueries(LIST);
      if (refusals.length > 0) throw refusals[0];
    },
  });
}
