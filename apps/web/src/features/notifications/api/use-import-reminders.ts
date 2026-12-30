import {useMutation} from '@tanstack/react-query';
import type {ImportReminderUnsubscribe} from '@wisp/contracts';

import {api} from '@/utils/api';

export function useTurnOffReminderByLink() {
  return useMutation({
    mutationFn: (token: string) =>
      api.post('/import-reminders/unsubscribe', {token} satisfies ImportReminderUnsubscribe, {
        failsInPlace: true,
      }),
  });
}
