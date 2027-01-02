import type {NestApplicationOptions} from '@nestjs/common';
import type {NestExpressApplication} from '@nestjs/platform-express';
import helmet from 'helmet';

import {ConfigurationService} from '@core/config/config.service';
import {mcpOriginMiddleware} from '@core/personal-access-token/mcp-origin.middleware';
import {readLongAddresses} from '@core/validation/long-addresses';

export const APP_OPTIONS = {
	forceCloseConnections: true,
	bodyParser: false,
} satisfies NestApplicationOptions;

export function configureApp(app: NestExpressApplication): void {
	const webOrigin = new URL(app.get(ConfigurationService).get('WEB_BASE_URL')).origin;

	app.disable('x-powered-by');
	app.use(helmet());
	app.useBodyParser('json');
	readLongAddresses(app);
	app.use(mcpOriginMiddleware(webOrigin));
	app.enableCors({origin: webOrigin, credentials: true});
	app.enableShutdownHooks();
}
