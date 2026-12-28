import {useQueryClient} from '@tanstack/react-query';
import {useState} from 'react';
import type {FieldValues, Path, UseFormSetError} from 'react-hook-form';

import {CURRENT_ACCOUNT_KEY, useTwoFactorEnabled} from '@/hooks/use-current-account';
import {reauthFailure, refuseField} from '@/utils/reauth';

export function useReauth<T extends FieldValues>(
  form: {setError: UseFormSetError<T>},
  {
    passwordField = 'password' as Path<T>,
    passwordOnly = false,
  }: {passwordField?: Path<T>; passwordOnly?: boolean} = {},
) {
  const queryClient = useQueryClient();
  const isOn = useTwoFactorEnabled();
  const [asksForCode, setAsksForCode] = useState(isOn && !passwordOnly);

  const showFailure = (error: unknown) => {
    const failure = reauthFailure(error);
    if (!failure) return false;
    if (failure.field === 'password') {
      refuseField(form, passwordField, failure.message);
      return true;
    }
    if (passwordOnly) return false;
    if (!asksForCode) {
      setAsksForCode(true);
      void queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
    }
    refuseField(form, 'twoFactorCode' as Path<T>, failure.message);
    return true;
  };
  return {asksForCode, showFailure};
}
