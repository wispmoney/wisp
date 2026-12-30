import {useFailureInPlace} from '@/hooks/use-failure-report';

export const READ_FAILED = "Couldn't read your file again";

export const useRereadFailure = () =>
  useFailureInPlace(`${READ_FAILED}. Try again.`, {
    toastId: 'bank-import-columns-failed',
    toast: {title: READ_FAILED, description: 'Try again.'},
  });
