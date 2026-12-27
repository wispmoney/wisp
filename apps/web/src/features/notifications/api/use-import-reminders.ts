import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {
  ImportReminder,
  ImportReminderUnsubscribe,
  ImportReminderUpdate,
} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {IMPORT_REMINDERS_KEY} from '@/features/banking/api/import-reminders';
import {api, wasToasted} from '@/utils/api';

export function useUpdateImportReminders() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: {id: 'import-reminders'},
    meta: {savesChange: true},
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
      if (!wasToasted(error)) notice.failure("Couldn't save the import reminder. Try again.");
    },
  });
}

export function useTurnOffReminderByLink() {
  return useMutation({
    mutationFn: (token: string) =>
      api.post('/import-reminders/unsubscribe', {token} satisfies ImportReminderUnsubscribe, {
        failsInPlace: true,
      }),
  });
}
