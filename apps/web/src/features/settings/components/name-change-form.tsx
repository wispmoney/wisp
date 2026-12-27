import {zodResolver} from '@hookform/resolvers/zod';
import {useEffect, useRef} from 'react';
import {useForm, useWatch} from 'react-hook-form';

import {TextField} from '@/components/core/field';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {NAME_SAVE_FAILED, usePatchAccount} from '../api/use-patch-account';
import {NameChangeDto, nameChangeDtoSchema} from '../types/name-change.dto';
import {FormButtons} from './form-buttons';
import {useFormFailure} from './use-form-failure';
import {useSettingsForm} from './use-settings-form';

export function NameChangeForm() {
  const currentName = useCurrentAccount({skipFetch: true}).currentAccount?.name ?? '';
  const {close} = useSettingsForm();
  const {patchAccount, isPending} = usePatchAccount();

  const form = useForm<NameChangeDto>({
    resolver: zodResolver(nameChangeDtoSchema),
    mode: 'onSubmit',
    defaultValues: {name: currentName},
  });
  const failure = useFormFailure(NAME_SAVE_FAILED, useWatch({control: form.control}));
  const waiting = useRef(isPending);
  useEffect(() => {
    if (!waiting.current || isPending) return;
    waiting.current = false;
    form.reset({name: currentName});
  }, [isPending, currentName, form]);

  const onSubmit = async ({name}: NameChangeDto) => {
    const trimmedName = name.trim();
    if (trimmedName === currentName.trim() && !failure.mayHaveSaved()) return close();
    const reportFailure = failure.attempt();
    try {
      await patchAccount({name: trimmedName});
      close();
    } catch (error) {
      reportFailure(error);
    }
  };

  const {errors} = form.formState;
  return (
    <form className='grid grid-cols-1 gap-4' onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <TextField
        {...form.register('name')}
        label='Name'
        type='text'
        autoComplete='name'
        autoFocus
        busy={isPending}
        failure={{text: errors.name?.message}}
      />
      <FormButtons
        failure={failure.inPlace}
        line='Shown across the app and used to greet you in emails.'
        busy={isPending}
        busyLabel='Saving…'
        submit='Save'
        leave={isPending ? 'Close' : 'Cancel'}
        onLeave={close}
      />
    </form>
  );
}
