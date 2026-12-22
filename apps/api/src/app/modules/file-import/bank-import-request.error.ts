import {BANK_IMPORT_REQUEST_ERROR_MESSAGES} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp.error';

export const importRequestError = WispError.family(BANK_IMPORT_REQUEST_ERROR_MESSAGES);
