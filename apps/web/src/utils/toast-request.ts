import {toast} from 'sonner';

import {wasToasted} from '@/utils/api';

type ToastRequestMessages<T> = {
  loading: string;
  success: string | ((data: T) => string | Promise<string>);
  /** Left out when the caller reports the failure itself, such as in a dialog that is still open. */
  error?: string;
};

/**
 * Like `toast.promise` for an API request, except that a failure the api wrapper already toasted
 * closes the loading toast instead of adding a second error. Rejects with the request's error.
 */
export async function toastRequest<T>(request: Promise<T>, messages: ToastRequestMessages<T>) {
  const id = toast.loading(messages.loading);
  let data: T;
  try {
    data = await request;
  } catch (error) {
    if (messages.error && !wasToasted(error)) toast.error(messages.error, {id});
    else toast.dismiss(id);
    throw error;
  }
  const {success} = messages;
  try {
    toast.success(typeof success === 'function' ? await success(data) : success, {id});
  } catch (error) {
    toast.dismiss(id);
    throw error;
  }
  return data;
}
