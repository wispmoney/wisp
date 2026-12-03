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

/** The owner's imported-files accounts: which are out of date, and the reminder email each has. */
export function useImportReminders({enabled = true} = {}) {
  return useQuery({
    queryKey: IMPORT_REMINDERS_KEY,
    queryFn: async () => (await api.get<ImportReminderList>('/import-reminders')).reminders,
    enabled,
  });
}

export function useUpdateImportReminder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({bankAccountId, day}: {bankAccountId: string} & ImportReminderUpdate) =>
      api.put<ImportReminder>(`/import-reminders/${bankAccountId}`, {
        day,
      } satisfies ImportReminderUpdate),
    onMutate: async ({bankAccountId, day}) => {
      await queryClient.cancelQueries({queryKey: IMPORT_REMINDERS_KEY, exact: true});
      const previous = queryClient.getQueryData<ImportReminder[]>(IMPORT_REMINDERS_KEY);
      if (previous) {
        queryClient.setQueryData<ImportReminder[]>(
          IMPORT_REMINDERS_KEY,
          previous.map((reminder) =>
            reminder.bankAccountId === bankAccountId ? {...reminder, day, paused: false} : reminder,
          ),
        );
      }
      return {previous};
    },
    onSuccess: (saved) =>
      queryClient.setQueryData<ImportReminder[]>(IMPORT_REMINDERS_KEY, (reminders) =>
        reminders?.map((reminder) =>
          reminder.bankAccountId === saved.bankAccountId ? saved : reminder,
        ),
      ),
    onError: (error, _update, context) => {
      if (context?.previous) queryClient.setQueryData(IMPORT_REMINDERS_KEY, context.previous);
      if (!wasToasted(error)) toast.error("Couldn't save the reminder. Try again.");
    },
  });
}

/** The link in a reminder email: its code turns that reminder off, logged in or not. */
export function useTurnOffReminderByLink() {
  return useMutation({
    mutationFn: (token: string) =>
      api.post('/import-reminders/unsubscribe', {token} satisfies ImportReminderUnsubscribe),
  });
}
