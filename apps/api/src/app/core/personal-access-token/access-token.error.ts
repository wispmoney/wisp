import {PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp.error';

export const accessTokenError = WispError.family(PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES);
