import {zodResolver} from '@hookform/resolvers/zod';
import {useForm} from 'react-hook-form';

import {PasswordReauthDto, passwordReauthDtoSchema} from '../../types/password-reauth.dto';

export const usePasswordReauthForm = () =>
  useForm<PasswordReauthDto>({
    resolver: zodResolver(passwordReauthDtoSchema),
    mode: 'onSubmit',
    defaultValues: {password: ''},
  });
