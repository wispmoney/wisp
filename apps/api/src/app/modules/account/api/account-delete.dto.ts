import type {AccountDeleteRequest} from '@wisp/contracts';

import {PasswordReauthDto} from '@modules/auth/api/dtos/two-factor.dto';

export class AccountDeleteDto extends PasswordReauthDto implements AccountDeleteRequest {}
