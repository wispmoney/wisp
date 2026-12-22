import {DataSource} from 'typeorm';

import {getApp} from '../setup/e2e.setup';

export async function createDisposableDatabase(database: string): Promise<DataSource> {
	const testDataSource = getApp().get(DataSource);
	await dropDisposableDatabase(database);
	await testDataSource.query(`CREATE DATABASE "${database}"`);
	const disposable = new DataSource({
		...testDataSource.options,
		database,
		synchronize: false,
		dropSchema: false,
		migrationsRun: false,
	} as typeof testDataSource.options);
	await disposable.initialize();
	await disposable.synchronize();
	return disposable;
}

export async function dropDisposableDatabase(database: string): Promise<void> {
	await getApp().get(DataSource).query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
}
