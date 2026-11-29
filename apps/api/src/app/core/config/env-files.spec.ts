import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseEnv} from 'node:util';

import {configSchema} from './config.schema';

const PLACEHOLDER = 'test-only-placeholder';

/** The configuration the API boots with from one of its tracked env files alone. */
function configFrom(file: string) {
	return configSchema.parse(parseEnv(readFileSync(join(__dirname, '../../../..', file), 'utf8')));
}

describe.each(['.env.test', '.env.development'])('%s', (file) => {
	it('leaves every feature that calls a model or a search provider off', () => {
		const config = configFrom(file);

		expect({
			AI_CATEGORIZATION_ENABLED: config.AI_CATEGORIZATION_ENABLED,
			AI_CATEGORIZATION_WEB_SEARCH_ENABLED: config.AI_CATEGORIZATION_WEB_SEARCH_ENABLED,
			MERCHANT_LOGOS_ENABLED: config.MERCHANT_LOGOS_ENABLED,
			FILE_IMPORT_MAPPER_ENABLED: config.FILE_IMPORT_MAPPER_ENABLED,
		}).toEqual({
			AI_CATEGORIZATION_ENABLED: false,
			AI_CATEGORIZATION_WEB_SEARCH_ENABLED: false,
			MERCHANT_LOGOS_ENABLED: false,
			FILE_IMPORT_MAPPER_ENABLED: false,
		});
	});

	it('holds no provider key but the test placeholder', () => {
		const config = configFrom(file);

		for (const key of ['ANTHROPIC_API_KEY', 'BRAVE_SEARCH_API_KEY', 'LOGO_DEV_SECRET_KEY'] as const) {
			expect([undefined, PLACEHOLDER]).toContain(config[key]);
		}
	});
});
