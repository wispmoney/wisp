import {READ_TIMEOUT_MS} from './read-timeout';
import {readStorage} from './storage';
import {ACCOUNT_SIGNAL_KEY, PENDING_LOGOUT_KEY} from './storage-keys';

type EarlyCheck = {answer: Promise<Response>; accountSignal: string | null};

declare global {
  interface Window {
    wispEarlyCheck?: EarlyCheck;
  }
}

const accountSignal = () => readStorage('local', ACCOUNT_SIGNAL_KEY);

export function startEarlySessionCheck(url: string) {
  if (!navigator.onLine || readStorage('local', PENDING_LOGOUT_KEY, 'true') === 'true') return;
  const check = {
    answer: fetch(url, {credentials: 'include', signal: AbortSignal.timeout(READ_TIMEOUT_MS)}),
    accountSignal: accountSignal(),
  };
  window.wispEarlyCheck = check;
  check.answer.catch(() => {
    if (window.wispEarlyCheck === check) delete window.wispEarlyCheck;
  });
}

export function takeEarlySessionCheck() {
  const check = window.wispEarlyCheck;
  delete window.wispEarlyCheck;
  return check?.accountSignal === accountSignal() ? check.answer : undefined;
}
