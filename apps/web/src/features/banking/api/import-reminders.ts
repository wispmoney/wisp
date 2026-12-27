import {queryOptions, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {ImportReminder, ImportReminderList, ImportReminderUpdate} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {api, wasToasted} from '@/utils/api';

export const IMPORT_REMINDERS_KEY = ['import-reminders'] as const;

const importRemindersQueryOptions = queryOptions({
  queryKey: IMPORT_REMINDERS_KEY,
  queryFn: async () => (await api.get<ImportReminderList>('/import-reminders')).reminders,
});

export function useImportReminders({enabled = true} = {}) {
  return useQuery({...importRemindersQueryOptions, enabled});
}

export function useUpdateImportReminders({failsInPlace = false} = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    scope: {id: 'import-reminders'},
    meta: {savesChange: true},
    mutationFn: async ({
      bankAccountIds,
      day,
    }: {bankAccountIds: string[]} & ImportReminderUpdate) => {
      const saves = bankAccountIds.map((id) =>
        api.put<ImportReminder>(`/import-reminders/${id}`, {day} satisfies ImportReminderUpdate, {
          failsInPlace,
        }),
      );
      await Promise.allSettled(saves);
      return Promise.all(saves);
    },
    onMutate: async ({bankAccountIds, day}) => {
      await queryClient.cancelQueries({queryKey: IMPORT_REMINDERS_KEY, exact: true});
      const previous = queryClient.getQueryData<ImportReminder[]>(IMPORT_REMINDERS_KEY);
      if (previous) {
        queryClient.setQueryData<ImportReminder[]>(
          IMPORT_REMINDERS_KEY,
          previous.map((reminder) =>
            bankAccountIds.includes(reminder.bankAccountId)
              ? {...reminder, day, paused: reminder.paused && day !== null}
              : reminder,
          ),
        );
      }
      return {previous};
    },
    onSuccess: (saved) =>
      queryClient.setQueryData<ImportReminder[]>(IMPORT_REMINDERS_KEY, (reminders) =>
        reminders?.map(
          (reminder) =>
            saved.find(({bankAccountId}) => bankAccountId === reminder.bankAccountId) ?? reminder,
        ),
      ),
    onError: (error, _update, context) => {
      if (context?.previous) queryClient.setQueryData(IMPORT_REMINDERS_KEY, context.previous);
      void queryClient.invalidateQueries({queryKey: IMPORT_REMINDERS_KEY, exact: true});
      if (!failsInPlace && !wasToasted(error))
        notice.failure("Couldn't save the import reminder. Try again.");
    },
  });
}
