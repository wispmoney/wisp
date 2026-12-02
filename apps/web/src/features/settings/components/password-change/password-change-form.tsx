import {zodResolver} from '@hookform/resolvers/zod';
import {useForm} from 'react-hook-form';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoStepCodeField} from '@/components/shared/two-step-code-field';
import {Button} from '@/components/ui/button';
import {Form, FormField} from '@/components/ui/form';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {ResponsiveDialogClose} from '@/components/ui/responsive-dialog';
import {useTwoStepEnabled} from '@/hooks/use-current-account';
import {reauthFailure, twoStepCodeOrNothing} from '@/utils/reauth';

import {useChangePassword} from '../../api/use-change-password';
import {PasswordChangeDto, passwordChangeDtoSchema} from '../../types/password-change.dto';

type PasswordChangeFormProps = {
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
};

export function PasswordChangeForm({setIsOpen}: PasswordChangeFormProps) {
  const form = useForm<PasswordChangeDto>({
    resolver: zodResolver(passwordChangeDtoSchema),
    mode: 'onSubmit',
  });

  const {changePassword, isPending} = useChangePassword();
  const twoStepEnabled = useTwoStepEnabled();

  async function onSubmit({twoStepCode, ...formData}: PasswordChangeDto) {
    await changePassword(
      {...formData, ...twoStepCodeOrNothing(twoStepCode)},
      {
        onError: (error) => {
          const failure = reauthFailure(error);
          if (failure?.field === 'twoStepCode') {
            form.setError('twoStepCode', {message: failure.message}, {shouldFocus: true});
          } else if (failure) {
            form.setError(
              'currentPassword',
              {message: 'Invalid current password.'},
              {shouldFocus: true},
            );
          }
        },
        onSuccess: () => {
          setIsOpen(false);
        },
      },
    );
  }

  return (
    <Form {...form}>
      <form className='grid items-start gap-4' onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FormField
          control={form.control}
          name='currentPassword'
          render={({field, fieldState}) => (
            <PasswordInputField<PasswordChangeDto, 'currentPassword'>
              field={field}
              fieldState={fieldState}
              label='Current password'
              id='current-password'
              autoComplete='current-password'
              disabled={isPending}
            />
          )}
        />
        <FormField
          control={form.control}
          name='newPassword'
          render={({field, fieldState}) => (
            <PasswordInputField<PasswordChangeDto, 'newPassword'>
              field={field}
              fieldState={fieldState}
              label='New password'
              description='Use at least 8 characters.'
              id='new-password'
              autoComplete='new-password'
              disabled={isPending}
            />
          )}
        />
        {twoStepEnabled && (
          <TwoStepCodeField<PasswordChangeDto>
            control={form.control}
            name='twoStepCode'
            id='password-change-two-step-code'
            disabled={isPending}
          />
        )}
        <div className='mt-4 mb-4 flex flex-col justify-end gap-4 md:mb-0 md:flex-row'>
          <Button
            type='submit'
            disabled={isPending}
            className='order-1 md:order-2'
            data-testid='change-password-confirm'
          >
            {isPending ? <PendingLabel>Changing password…</PendingLabel> : 'Change password'}
          </Button>
          <ResponsiveDialogClose asChild className='order-2 md:order-1'>
            <Button variant='outline' type='button'>
              Cancel
            </Button>
          </ResponsiveDialogClose>
        </div>
      </form>
    </Form>
  );
}
