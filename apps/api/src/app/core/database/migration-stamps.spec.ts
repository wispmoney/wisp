import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

type MigrationFile = {fileName: string; source: string};

// Both ran in production under these names; renaming either would make TypeORM run it again.
const SHARED_STAMPS_THAT_RAN = [
	['20261014220000-categorize-own-transfers.ts', '20261014220000-refresh-bank-transaction-merchant-keys.ts'],
];

/**
 * TypeORM orders migrations by the stamp at the end of each class's `name` and records them by that name, so every
 * file's stamp is the stamp of its class and its `name`, and no two files share one.
 */
function migrationStampProblems(files: readonly MigrationFile[]): string[] {
	const problems: string[] = [];
	const filesByStamp = new Map<string, string[]>();
	for (const {fileName, source} of files) {
		const stamp = fileName.match(/^(\d{14})-/)?.[1];
		if (!stamp) {
			problems.push(`${fileName}: the file name does not start with a 14-digit stamp`);
			continue;
		}
		filesByStamp.set(stamp, [...(filesByStamp.get(stamp) ?? []), fileName]);
		const className = source.match(/export class (\w+?)(\d{14}) implements MigrationInterface/);
		const name = source.match(/\bname = '(\w+?)(\d{14})'/);
		if (className?.[2] !== stamp) problems.push(`${fileName}: the class name does not end with ${stamp}`);
		if (name?.[2] !== stamp) problems.push(`${fileName}: \`name\` does not end with ${stamp}`);
	}
	const allowed = new Set(SHARED_STAMPS_THAT_RAN.map((pair) => [...pair].sort().join(' ')));
	for (const [stamp, fileNames] of filesByStamp) {
		if (fileNames.length > 1 && !allowed.has([...fileNames].sort().join(' '))) {
			problems.push(`${stamp} is shared by ${fileNames.join(', ')}`);
		}
	}
	return problems;
}

function migration(fileName: string, className: string, name = className): MigrationFile {
	return {
		fileName,
		source: `export class ${className} implements MigrationInterface {\n\tname = '${name}';\n}\n`,
	};
}

describe('migration stamps', () => {
	it('gives every migration its own stamp, the one in its class and name, apart from the pair that ran shared', () => {
		const directory = join(__dirname, 'migrations');
		const files = readdirSync(directory)
			.filter((fileName) => fileName.endsWith('.ts'))
			.map((fileName) => ({fileName, source: readFileSync(join(directory, fileName), 'utf8')}));

		expect(files.map(({fileName}) => fileName)).toEqual(expect.arrayContaining(SHARED_STAMPS_THAT_RAN.flat()));
		expect(migrationStampProblems(files)).toEqual([]);
	});

	it('reports a stamp two new migrations share', () => {
		expect(
			migrationStampProblems([
				migration('20270101120000-add-example-column.ts', 'AddExampleColumn20270101120000'),
				migration('20270101120000-backfill-example-column.ts', 'BackfillExampleColumn20270101120000'),
			]),
		).toEqual([
			'20270101120000 is shared by 20270101120000-add-example-column.ts, 20270101120000-backfill-example-column.ts',
		]);
	});

	it('reports a file whose class or name carries another stamp', () => {
		expect(
			migrationStampProblems([
				migration('20270101120000-add-example-column.ts', 'AddExampleColumn20270101130000'),
				migration(
					'20270102120000-backfill-example-column.ts',
					'BackfillExampleColumn20270102120000',
					'BackfillExampleColumn20270102130000',
				),
			]),
		).toEqual([
			'20270101120000-add-example-column.ts: the class name does not end with 20270101120000',
			'20270101120000-add-example-column.ts: `name` does not end with 20270101120000',
			'20270102120000-backfill-example-column.ts: `name` does not end with 20270102120000',
		]);
	});
});
