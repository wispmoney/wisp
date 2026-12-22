import {TokenSearchParams} from '@/features/auth/types/token.dto';

import {EmailUtils} from '../utils/email-utils';
import {UNKNOWN_TOKEN} from './auth.data';

type Params = {
  name: string;
  params: TokenSearchParams | Record<string, string>;
};

export const invalidEmailChangeVerifySearchParams: Array<Params> = [
  {
    name: 'no param',
    params: {},
  },
  {
    name: 'only token param',
    params: {token: UNKNOWN_TOKEN},
  },
  {
    name: 'only email param',
    params: {email: EmailUtils.uniqueAddress()},
  },
  {
    name: 'email and token but invalid email format',
    params: {email: 'invalid-email', token: UNKNOWN_TOKEN},
  },
  {
    name: 'email and token but invalid token format',
    params: {email: EmailUtils.uniqueAddress(), token: 'invalid'},
  },
  {
    name: 'unexpected param and missing required ones',
    params: {foo: 'bar'},
  },
  {
    name: 'param with no value (email)',
    params: {email: '', token: UNKNOWN_TOKEN},
  },
  {
    name: 'param with no value (token)',
    params: {email: EmailUtils.uniqueAddress(), token: ''},
  },
];
