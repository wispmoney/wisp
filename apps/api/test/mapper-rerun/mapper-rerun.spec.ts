import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';

import type {NormalizedRow, NormalizedStatement} from '@modules/file-import/parsers/parse-result';
import {validateCsvLayout} from '@modules/file-import/parsers/tables/csv-layout';
import {readCsvLayout} from '@modules/file-import/parsers/tables/csv-layout-reader';
import {TableSample, sampleTable} from '@modules/file-import/parsers/tables/table-sample';
import {buildLayout} from '@modules/file-import/saved-layouts/bank-import-layout.service';
import {
	LAYOUT_ANSWER_JSON_SCHEMA,
	LAYOUT_MAPPER_INSTRUCTIONS,
	layoutAnswerSchema,
	toMapperInput,
} from '@modules/file-import/saved-layouts/mapper/layout-mapper.contract';

import {filesWispReads} from '../utils/import-files';

const MODEL = process.env.FILE_IMPORT_MAPPER_MODEL ?? 'claude-sonnet-5-6';

function askMapper(sample: TableSample): unknown {
	const {ANTHROPIC_API_KEY: _paidApiKey, ...env} = process.env;
	const run = spawnSync(
		'claude',
		[
			'-p',
			'--model',
			MODEL,
			'--effort',
			'low',
			'--tools',
			'',
			'--setting-sources',
			'',
			'--system-prompt',
			LAYOUT_MAPPER_INSTRUCTIONS,
			'--json-schema',
			JSON.stringify(LAYOUT_ANSWER_JSON_SCHEMA),
			'--output-format',
			'json',
			JSON.stringify(toMapperInput(sample)),
		],
		// Claude Code: without an API key the CLI runs on the signed-in subscription, never on the paid API; outside the repo it reads no project instructions.
		{encoding: 'utf8', env, cwd: tmpdir(), timeout: 120_000},
	);
	if (run.status !== 0) throw new Error(`claude exited ${run.status}: ${run.stderr}`);
	return (JSON.parse(run.stdout) as {structured_output?: unknown}).structured_output;
}

const wordsOf = ({description, remittanceInformation}: NormalizedRow): string[] =>
	[description, remittanceInformation]
		.join(' ')
		.toLowerCase()
		.match(/[\p{L}\d]+/gu) ?? [];

type Statement = Pick<NormalizedStatement, 'accountIban' | 'accountOtherId' | 'rows'>;

const comparable = (
	statements: readonly Statement[],
	{hasAccounts, hasValueDates}: {hasAccounts: boolean; hasValueDates: boolean},
) =>
	statements
		.flatMap(({accountIban, accountOtherId, rows}) =>
			rows.map((row) => ({
				values: [
					hasAccounts && (accountIban ?? accountOtherId),
					hasValueDates && row.valueDate,
					row.bookingDate,
					row.amount,
					row.currency,
					row.balanceAfter,
					row.counterpartyName,
				],
				words: wordsOf(row),
			})),
		)
		.sort((left, right) => (JSON.stringify(left) < JSON.stringify(right) ? -1 : 1));

describe('The column mapper', () => {
	const files = filesWispReads().filter(
		({source, expected}) => source.origin === 'rewritten' && expected.format === 'csv',
	);

	it.each(files.map((file) => [file.id, file] as const))(
		'maps the columns of %s as its bank fills them',
		(_, {bytes, expected}) => {
			const inFile = {
				hasAccounts: expected.statements.some(({accountIban, accountOtherId}) => accountIban ?? accountOtherId),
				hasValueDates: expected.statements.some(({rows}) => rows.some(({valueDate}) => valueDate)),
			};
			const rows = comparable(expected.statements, inFile);
			const sample = sampleTable(bytes)!;

			const answer = layoutAnswerSchema.parse(askMapper(sample));
			const built = buildLayout(answer, sample, expected.statements[0].accountCurrency);
			const valid = built && validateCsvLayout(built.layout);

			expect(valid).toMatchObject({ok: true});
			const read = valid?.ok && readCsvLayout(bytes, [valid.layout], {owned: true});
			const mapped = comparable((read || {statements: []}).statements, inFile);
			expect(mapped.map(({values}) => values)).toEqual(rows.map(({values}) => values));
			expect(rows.flatMap(({words}, row) => words.filter((word) => !mapped[row].words.includes(word)))).toEqual(
				[],
			);
		},
		180_000,
	);
});
