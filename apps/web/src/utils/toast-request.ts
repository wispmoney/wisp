import {notice} from '@/components/core/notice';
import {wasToasted} from '@/utils/api';

type ToastRequestMessages<T> = {
  loading: string;
  success: string | ((data: T) => string | Promise<string>);
  error?: string;
};

export async function toastRequest<T>(request: Promise<T>, messages: ToastRequestMessages<T>) {
  const id = notice.waiting(messages.loading);
  let data: T;
  try {
    data = await request;
  } catch (error) {
    if (messages.error && !wasToasted(error)) notice.failure(messages.error, {id});
    else notice.close(id);
    throw error;
  }
  const {success} = messages;
  try {
    notice(typeof success === 'function' ? await success(data) : success, {id});
  } catch (error) {
    notice.close(id);
    throw error;
  }
  return data;
}
