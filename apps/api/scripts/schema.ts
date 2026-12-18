import {NestFactory} from '@nestjs/core';
import {DataSource} from 'typeorm';

import {AppModule} from '../src/app.module';
import {installSchemaExtras} from '../src/app/core/database/synchronized-schema-extras';

schema();

async function schema() {
	const app = await NestFactory.createApplicationContext(AppModule, {logger: ['error', 'warn']});
	const dataSource = app.get(DataSource);

	console.log('Synchronizing database schema...');
	await dataSource.synchronize();
	await installSchemaExtras(dataSource);
	console.log('Schema synchronized.');

	await app.close();
	process.exit(0);
}
