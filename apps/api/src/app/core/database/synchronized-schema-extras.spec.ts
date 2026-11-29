import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

import {SCHEMA_EXTRA_MIGRATIONS} from './synchronized-schema-extras';

const MIGRATIONS = join(__dirname, 'migrations');
const CREATES_TRIGGER_OR_FUNCTION = /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?(?:TRIGGER|FUNCTION)\b/i;

describe('SCHEMA_EXTRA_MIGRATIONS', () => {
	it('reruns every migration that creates a trigger or a function, which synchronize cannot', () => {
		const installing = readdirSync(MIGRATIONS)
			.filter((fileName) => fileName.endsWith('.ts'))
			.map((fileName) => readFileSync(join(MIGRATIONS, fileName), 'utf8'))
			.filter((source) => CREATES_TRIGGER_OR_FUNCTION.test(source))
			.map((source) => source.match(/export class (\w+) implements MigrationInterface/)?.[1])
			.sort();

		expect(installing.length).toBeGreaterThan(0);
		expect(SCHEMA_EXTRA_MIGRATIONS.map(({name}) => name).sort()).toEqual(expect.arrayContaining(installing));
	});
});
