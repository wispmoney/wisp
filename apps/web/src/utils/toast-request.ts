import {toast} from 'sonner';

import {wasToasted} from '@/utils/api';

type ToastRequestMessages<T> = {
  loading: string;
  success: string | ((data: T) => string | Promise<string>);
  error?: string;
};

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
