import {zodResolver} from '@hookform/resolvers/zod';
import {useEffect, useRef} from 'react';
import {useForm} from 'react-hook-form';

import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {Input} from '@/components/ui/input';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {useFailureReport} from '@/hooks/use-failure-report';

import {NAME_SAVE_FAILED, usePatchAccount} from '../api/use-patch-account';
import {NameChangeDto, nameChangeDtoSchema} from '../types/name-change.dto';
import {SettingsFormActions} from './settings-form';
import {useSettingsForm} from './use-settings-form';

export function NameChangeForm() {
  const currentName = useCurrentAccount({skipFetch: true}).currentAccount?.name ?? '';
  const {close} = useSettingsForm();
  const {patchAccount, isPending} = usePatchAccount();
  const failure = useFailureReport(NAME_SAVE_FAILED);
  const {trackOpen} = failure;
  useEffect(() => trackOpen(true), [trackOpen]);

  const form = useForm<NameChangeDto>({
    resolver: zodResolver(nameChangeDtoSchema),
    mode: 'onSubmit',
    defaultValues: {name: currentName},
  });
  // Opened while an earlier save ran, the form shows the saved name once it ends.
  const waiting = useRef(isPending);
  useEffect(() => {
    if (!waiting.current || isPending) return;
    waiting.current = false;
    form.reset({name: currentName});
  }, [isPending, currentName, form]);

  const onSubmit = async ({name}: NameChangeDto) => {
    const trimmedName = name.trim();
    if (trimmedName === currentName.trim()) return close();
    const reportFailure = failure.attempt();
    try {
      await patchAccount({name: trimmedName});
      close();
    } catch (error) {
      reportFailure(error);
    }
  };

  return (
    <Form {...form}>
      <form className='grid gap-4' onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <p className='text-body-small text-muted-foreground'>
          Shown across the app and used to greet you in emails.
        </p>
        {failure.failed && <FailureAlert>{NAME_SAVE_FAILED}</FailureAlert>}
        <FormField
          control={form.control}
          name='name'
          render={({field}) => (
            <FormItem>
              <FormLabel>Name</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  id='name'
                  type='text'
                  autoComplete='name'
                  autoFocus
                  disabled={isPending}
                  data-testid='name-input'
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {/* Leaving while a save runs is allowed: a toast reports its outcome. */}
        <SettingsFormActions>
          <Button type='submit' disabled={isPending} data-testid='save-name-button'>
            {isPending ? <PendingLabel>Saving…</PendingLabel> : 'Save'}
          </Button>
          <Button variant='outline' type='button' onClick={close}>
            {isPending ? 'Close' : 'Cancel'}
          </Button>
        </SettingsFormActions>
      </form>
    </Form>
  );
}
