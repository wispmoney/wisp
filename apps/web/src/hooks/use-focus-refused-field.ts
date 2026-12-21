import {useEffect} from 'react';
import type {FieldValues, Path, UseFormReturn} from 'react-hook-form';

import {REFUSED} from '@/utils/reauth';

export function useFocusRefusedField<T extends FieldValues>(
  form: UseFormReturn<T>,
  name: Path<T>,
  disabled: boolean,
) {
  const {setFocus} = form;
  const {error} = form.getFieldState(name, form.formState);
  useEffect(() => {
    if (error?.type === REFUSED && !disabled) setFocus(name, {shouldSelect: true});
  }, [error, disabled, name, setFocus]);
}
