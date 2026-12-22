import {assertStagingDatabaseTarget} from './set-staging-password';

describe('staging account password reset', () => {
	it('accepts only the dedicated staging refresh database and local Postgres service', () => {
		expect(() => assertStagingDatabaseTarget('wisp_staging_refresh', 'postgres')).not.toThrow();
		expect(() => assertStagingDatabaseTarget('wisp_staging', 'postgres')).toThrow(
			'staging refresh database host and name',
		);
		expect(() => assertStagingDatabaseTarget('wisp_staging_refresh', 'production-db.internal')).toThrow(
			'staging refresh database host and name',
		);
	});
});
