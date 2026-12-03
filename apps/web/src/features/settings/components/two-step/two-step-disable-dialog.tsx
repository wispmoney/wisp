import {zodResolver} from '@hookform/resolvers/zod';
import {useForm} from 'react-hook-form';
import {z} from 'zod';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoStepCodeField} from '@/components/shared/two-step-code-field';
import {Button} from '@/components/ui/button';
import {Form, FormField} from '@/components/ui/form';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {passwordSchema} from '@/types/validation';
import {reauthFailure, twoStepCodeOrNothing, twoStepCodeSchema} from '@/utils/reauth';

import {useDisableTwoStep} from '../../api/use-two-step';

const disableSchema = z.object({password: passwordSchema(), twoStepCode: twoStepCodeSchema});
type DisableDto = z.infer<typeof disableSchema>;

type TwoStepDisableDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Give it a new `key` for each opening, so a typed password never outlives the dialog. */
export function TwoStepDisableDialog({open, onOpenChange}: TwoStepDisableDialogProps) {
  const disable = useDisableTwoStep();
  const form = useForm<DisableDto>({
    resolver: zodResolver(disableSchema),
    defaultValues: {password: '', twoStepCode: ''},
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (disable.isPending) return;
    onOpenChange(nextOpen);
  };

  const submit = async ({password, twoStepCode}: DisableDto) => {
    await disable.mutateAsync(
      {password, ...twoStepCodeOrNothing(twoStepCode)},
      {
        onError: (error) => {
          const failure = reauthFailure(error);
          if (failure)
            form.setError(failure.field, {message: failure.message}, {shouldFocus: true});
        },
        onSuccess: () => onOpenChange(false),
      },
    );
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent dismiss='cancel' className='md:w-104'>
        <ResponsiveDialogHeader className='text-start'>
          <ResponsiveDialogTitle>Turn off two-factor authentication</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Logging in will ask only for your password. Your backup codes stop working.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <Form {...form}>
          <form
            onSubmit={(event) =>
              void form
                .handleSubmit(submit)(event)
                .catch(() => undefined)
            }
            className='grid gap-4'
            noValidate
          >
            <ResponsiveDialogBody className='grid gap-4'>
              <FormField
                control={form.control}
                name='password'
                render={({field, fieldState}) => (
                  <PasswordInputField<DisableDto, 'password'>
                    field={field}
                    fieldState={fieldState}
                    label='Your password'
                    id='two-step-disable-password'
                    autoComplete='current-password'
                    disabled={disable.isPending}
                  />
                )}
              />
              <TwoStepCodeField<DisableDto>
                control={form.control}
                name='twoStepCode'
                id='two-step-disable-code'
                disabled={disable.isPending}
              />
            </ResponsiveDialogBody>
            <ResponsiveDialogFooter className='gap-2'>
              <Button
                type='submit'
                disabled={disable.isPending}
                className='max-sm:h-11 md:order-2'
                data-testid='two-step-disable-submit'
              >
                {disable.isPending ? <PendingLabel>Turning off…</PendingLabel> : 'Turn off'}
              </Button>
              <ResponsiveDialogClose asChild>
                <Button
                  type='button'
                  variant='outline'
                  disabled={disable.isPending}
                  className='max-sm:h-11 md:order-1'
                >
                  Cancel
                </Button>
              </ResponsiveDialogClose>
            </ResponsiveDialogFooter>
          </form>
        </Form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
