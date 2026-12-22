import {toast} from 'sonner';

export const toastFailure = (about: string, message: string) =>
  toast.error(message, {description: about});

export const toastOutcome = (about: string, message: string) =>
  toast(message, {description: about});
