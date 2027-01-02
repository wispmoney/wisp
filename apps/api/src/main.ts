import {NestFactory} from '@nestjs/core';
import {NestExpressApplication} from '@nestjs/platform-express';

import {ConfigurationService} from '@core/config/config.service';

import {AppModule} from './app.module';
import {APP_OPTIONS, configureApp} from './configure-app';

async function bootstrap() {
	const app = await NestFactory.create<NestExpressApplication>(AppModule, APP_OPTIONS);
	const config = app.get(ConfigurationService);

	configureApp(app);
	if (config.get('NODE_ENV') === 'production') app.set('trust proxy', 1);

	await app.listen(config.get('PORT'));
}
bootstrap().catch((error: unknown) => {
	console.error(error);
	process.exit(1);
});
