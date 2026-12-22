import {authError} from '@core/errors/wisp.error';

export const accountNotFound = () => authError(404, 'account_not_found');
