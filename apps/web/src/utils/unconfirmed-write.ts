import {HttpError, NetworkError, SessionChangedError} from '@/utils/api';

export function isUnconfirmed(error: unknown) {
  if (error instanceof NetworkError) return error.sent;
  if (error instanceof SessionChangedError) return false;
  return !(error instanceof HttpError) || error.status >= 500;
}

export const readAgainIfUnconfirmed = (readAgain: () => unknown) => (error: unknown) => {
  if (isUnconfirmed(error)) void readAgain();
};
