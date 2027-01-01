import type {CorsOptionsDelegate} from '@nestjs/common/interfaces/external/cors-options.interface';
import type {Request} from 'express';

import {ConfigurationService} from '@core/config/config.service';

export const EXAMPLE_ANSWERS_PATH = '/example-answers';

export function corsOrigins(config: Pick<ConfigurationService, 'get'>): CorsOptionsDelegate<Request> {
	const web = {origin: new URL(config.get('WEB_BASE_URL')).origin, credentials: true};
	const site = {origin: new URL(config.get('SITE_BASE_URL')).origin, methods: ['GET']};
	return (request, decide) => decide(null, request.path === EXAMPLE_ANSWERS_PATH ? site : web);
}
