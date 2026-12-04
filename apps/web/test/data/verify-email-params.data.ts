import {faker} from '@faker-js/faker';

import {EmailVerifySearchParams} from '@/features/auth/types/email-verify.dto';

type Params = {
  name: string;
  params: EmailVerifySearchParams | Record<string, string>;
  /** Whether the link still names a valid address, which a signed-out tab confirms with the password. */
  hasEmail: boolean;
};

export const invalidEmailVerifySearchParams: Array<Params> = [
  {
    name: 'no param',
    hasEmail: false,
    params: {},
  },
  {
    name: 'only code param',
    hasEmail: false,
    params: {code: faker.string.numeric(6)},
  },
  {
    name: 'only email param',
    hasEmail: true,
    params: {email: faker.internet.email()},
  },
  {
    name: 'email and code but invalid email format',
    hasEmail: false,
    params: {email: 'invalid-email', code: faker.string.numeric(6)},
  },
  {
    name: 'email and code but invalid code format (non-numeric)',
    hasEmail: true,
    params: {email: faker.internet.email(), code: 'abcdef'},
  },
  {
    name: 'email and code but invalid code format (wrong length)',
    hasEmail: true,
    params: {email: faker.internet.email(), code: '123'},
  },
  {
    name: 'unexpected param and missing required ones',
    hasEmail: false,
    params: {foo: 'bar'},
  },
  {
    name: 'param with no value (email)',
    hasEmail: false,
    params: {email: '', code: faker.string.numeric(6)},
  },
  {
    name: 'param with no value (code)',
    hasEmail: true,
    params: {email: faker.internet.email(), code: ''},
  },
];
