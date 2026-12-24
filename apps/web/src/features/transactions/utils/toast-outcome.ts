import {notice} from '@/components/core/notice';

export const toastFailure = (about: string, message: string) =>
  notice.failure(message, {description: about});

export const toastOutcome = (about: string, message: string) =>
  notice(message, {description: about});
