import {zodResolver} from '@hookform/resolvers/zod';
import {
  type DefaultValues,
  type FieldValues,
  type Path,
  type UseFormRegisterReturn,
  type UseFormReturn,
  useForm,
} from 'react-hook-form';
import type {ZodType} from 'zod';

import {emptyAsMissing} from '../utils/typed-value';

export function useAccessForm<Values extends FieldValues>(
  schema: ZodType<Values, Values>,
  {onTyped, ...options}: {defaultValues: DefaultValues<NoInfer<Values>>; onTyped: () => void},
): UseFormReturn<Values> & {field: (name: Path<Values>) => UseFormRegisterReturn} {
  const form = useForm<Values>({
    ...options,
    resolver: zodResolver(schema),
    reValidateMode: 'onSubmit',
  });
  const field = (name: Path<Values>) =>
    form.register(name, {
      setValueAs: emptyAsMissing,
      onChange: () => {
        form.clearErrors(name);
        onTyped();
      },
    });
  return {...form, field};
}
