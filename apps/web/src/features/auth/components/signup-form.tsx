import {zodResolver} from '@hookform/resolvers/zod';
import {Loader} from 'lucide-react';
import {useState} from 'react';
import {useForm} from 'react-hook-form';

import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {Input} from '@/components/ui/input';
import {PasswordInputField} from '@/components/ui/password-input-field';

import {useSignUp} from '../api/use-signup';
import {SignUpDto, signUpDtoSchema} from '../types/signup.dto';
import {SIGN_UP_REFUSAL_MESSAGES, signUpRefusal} from '../utils/sign-up-refusal';

export function SignUpForm() {
  const {signUp, isPending} = useSignUp();

  const form = useForm<SignUpDto>({
    resolver: zodResolver(signUpDtoSchema),
    mode: 'onSubmit',
  });

  const [paused, setPaused] = useState(false);

  async function onSubmit(formData: SignUpDto) {
    setPaused(false);
    await signUp(formData, {
      onError: (error) => {
        const refusal = signUpRefusal(error);
        if (error.status === 409) {
          form.setError('email', {message: 'This email is already in use.'}, {shouldFocus: true});
        } else if (refusal === 'disposable_email') {
          form.setError(
            'email',
            {message: SIGN_UP_REFUSAL_MESSAGES.disposable_email},
            {shouldFocus: true},
          );
        } else if (refusal === 'sign_up_paused') {
          setPaused(true);
        }
      },
    });
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <div className='grid gap-3'>
          <FormField
            control={form.control}
            name='email'
            render={({field}) => (
              <FormItem>
                <FormLabel htmlFor='email'>Email</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={field.value ?? ''}
                    id='email'
                    data-testid='signup-email-input'
                    placeholder='example@domain.com'
                    type='email'
                    autoCapitalize='none'
                    autoComplete='email'
                    autoCorrect='off'
                    disabled={isPending}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='password'
            render={({field, fieldState}) => (
              <PasswordInputField<SignUpDto, 'password'>
                field={field}
                fieldState={fieldState}
                label='Password'
                id='password'
                autoComplete='new-password'
                disabled={isPending}
              />
            )}
          />
          <Button type='submit' data-testid='signup-submit' disabled={isPending} className='mt-1'>
            {isPending ? (
              <>
                <span>Creating account…</span>
                <Loader className='h-4 w-4 animate-slow-spin' />
              </>
            ) : (
              <span>Create account</span>
            )}
          </Button>
          {paused && (
            <Alert role='alert' variant='warning'>
              <AlertDescription className='text-foreground'>
                {SIGN_UP_REFUSAL_MESSAGES.sign_up_paused}
              </AlertDescription>
            </Alert>
          )}
        </div>
      </form>
    </Form>
  );
}
