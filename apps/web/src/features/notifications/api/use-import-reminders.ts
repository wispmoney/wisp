import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  ImportReminder,
  ImportReminderList,
  ImportReminderUnsubscribe,
  ImportReminderUpdate,
} from '@wisp/contracts';
import {toast} from 'sonner';

import {api, wasToasted} from '@/utils/api';

export const IMPORT_REMINDERS_KEY = ['import-reminders'] as const;

export function useImportReminders({enabled = true} = {}) {
  return useQuery({
    queryKey: IMPORT_REMINDERS_KEY,
    queryFn: async () => (await api.get<ImportReminderList>('/import-reminders')).reminders,
    enabled,
  });
}

export function useUpdateImportReminders() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: {id: 'import-reminders'},
    mutationFn: async ({
      bankAccountIds,
      day,
    }: {bankAccountIds: string[]} & ImportReminderUpdate) => {
      const saves = bankAccountIds.map((id) =>
        api.put<ImportReminder>(`/import-reminders/${id}`, {day} satisfies ImportReminderUpdate),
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
      if (!wasToasted(error)) toast.error("Couldn't save the import reminder. Try again.");
    },
  });
}

export function useTurnOffReminderByLink() {
  return useMutation({
    mutationFn: (token: string) =>
      api.post('/import-reminders/unsubscribe', {token} satisfies ImportReminderUnsubscribe),
  });
}
