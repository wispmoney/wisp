import type {NestApplicationOptions} from '@nestjs/common';
import type {NestExpressApplication} from '@nestjs/platform-express';
import helmet from 'helmet';

import {ConfigurationService} from '@core/config/config.service';
import {corsOrigins} from '@core/cors/cors-origins';
import {mcpOriginMiddleware} from '@core/personal-access-token/mcp-origin.middleware';
import {readLongAddresses} from '@core/validation/long-addresses';

export const APP_OPTIONS = {
	forceCloseConnections: true,
	bodyParser: false,
} satisfies NestApplicationOptions;

export function configureApp(app: NestExpressApplication): void {
	const config = app.get(ConfigurationService);

	app.disable('x-powered-by');
	app.use(helmet());
	app.useBodyParser('json');
	readLongAddresses(app);
	app.use(mcpOriginMiddleware(new URL(config.get('WEB_BASE_URL')).origin));
	app.enableCors(corsOrigins(config));
	app.enableShutdownHooks();
}
