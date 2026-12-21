import {WispError} from '@core/errors/wisp-error';

export const bankingSyncCooldown = (retryAfterSeconds: number) =>
	WispError.tooManyRequests(retryAfterSeconds, {rateLimitSource: 'enable-banking'});
