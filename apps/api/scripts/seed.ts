import {NestFactory} from '@nestjs/core';
import {DataSource} from 'typeorm';

import {AppModule} from '../src/app.module';
import {installSchemaExtras} from '../src/app/core/database/synchronized-schema-extras';
import {OperatorSettings} from '../src/app/core/operator-settings/operator-settings.entity';
import {seedAccounts} from './seed-data/seed-accounts';
import {seedBankingData} from './seed-data/seed-banking-data';
import {seedExampleAccount} from './seed-data/seed-example-account';
import {seedHomeData} from './seed-data/seed-home-data';
import {seedRecurringData} from './seed-data/seed-recurring-data';

seed();

async function seed() {
	await truncate();
	const app = await bootstrap();

	console.log('Seeding database...');
	await seedAccounts(app);
	await openSignUpAndDemo(app.get(DataSource));
	await seedBankingData(app);
	await seedRecurringData(app);
	await seedHomeData(app);
	await seedExampleAccount(app);

	console.log('Seeding complete.');
	await app.close();
	process.exit(0);
}

const SEEDED_SIGN_UP_DAILY_LIMIT = 1_000_000;

async function openSignUpAndDemo(dataSource: DataSource) {
	await dataSource
		.getRepository(OperatorSettings)
		.upsert({id: 1, signUpDailyLimit: SEEDED_SIGN_UP_DAILY_LIMIT, demoOpen: true}, ['id']);
}

async function bootstrap() {
	const app = await NestFactory.createApplicationContext(AppModule, {logger: ['error', 'warn']});
	const dataSource = app.get(DataSource);
	await dataSource.synchronize();
	await installSchemaExtras(dataSource);
	return app;
}

async function truncate() {
	const dataSource = new DataSource({
		type: 'postgres',
		host: process.env.DB_HOST,
		port: parseInt(process.env.DB_PORT!),
		username: process.env.DB_USERNAME,
		password: process.env.DB_PASSWORD,
		database: process.env.DB_NAME,
		logging: ['error', 'warn'],
		synchronize: false,
	});

	try {
		await dataSource.initialize();
		console.log('Recreating schema...');
		await dataSource.query('DROP SCHEMA public CASCADE;');
		await dataSource.query('CREATE SCHEMA public;');
		console.log('Public schema recreated.');
	} finally {
		if (dataSource.isInitialized) await dataSource.destroy();
	}
}
