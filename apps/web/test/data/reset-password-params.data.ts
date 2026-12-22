import {TokenSearchParams} from '@/features/auth/types/token.dto';

import {EmailUtils} from '../utils/email-utils';
import {UNKNOWN_TOKEN} from './auth.data';

type Params = {
  name: string;
  params: TokenSearchParams & {
    [key: string]: string | undefined;
  };
};

export const invalidResetPasswordSearchParams: Array<Params> = [
  {
    name: 'token is missing from URL',
    params: {email: EmailUtils.uniqueAddress()},
  },
  {
    name: 'email is missing from URL',
    params: {token: UNKNOWN_TOKEN},
  },
  {
    name: 'token is not a valid UUID in URL',
    params: {token: 'not-a-valid-uuid', email: EmailUtils.uniqueAddress()},
  },
  {
    name: 'email format is invalid in URL',
    params: {token: UNKNOWN_TOKEN, email: 'not-an-email-address'},
  },
  {
    name: 'token is empty in URL',
    params: {token: '', email: EmailUtils.uniqueAddress()},
  },
  {
    name: 'email is empty in URL',
    params: {token: UNKNOWN_TOKEN, email: ''},
  },
  {
    name: 'no params (navigating to /reset-password)',
    params: {},
  },
  {
    name: 'unexpected parameter and missing required ones',
    params: {foo: 'bar'},
  },
];
