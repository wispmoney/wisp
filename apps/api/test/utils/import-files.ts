import {BANK_LIST} from '@wisp/contracts';
import {readFileSync, readdirSync} from 'node:fs';
import {join, relative} from 'node:path';
import {z} from 'zod';

import {NormalizedStatement, PARSE_REFUSAL_CODES, StatementFormat} from '@modules/file-import/parsers/parse-result';

const ROOT = join(__dirname, '../import-files');
export const SOURCE = 'source.json';
export const EXPECTED = 'expected.json';
export const REWRITE = 'rewrite.json';
const NO_BANK = 'any-bank';

const text = z.string().trim().min(1);
export const sourceRecord = z
	.strictObject({
		bank: text.nullable(),
		format: z.enum(['abnAmroTxt', 'camt053', 'csv', 'html', 'mt940', 'ofx', 'xls', 'xlsx']),
		exportYear: z
			.string()
			.regex(/\b\d{4}$/)
			.nullable(),
		origin: z.enum(['hand-made', 'rewritten']),
		read: z.union([z.enum(['built-in', 'saved-mapping']), z.strictObject({refused: z.enum(PARSE_REFUSAL_CODES)})]),
		publicSources: z
			.array(
				z.strictObject({
					link: z.url(),
					commit: z
						.string()
						.regex(/^[0-9a-f]{8,40}$/)
						.nullable(),
					path: text.nullable(),
				}),
			)
			.nullable(),
		licence: text.nullable(),
		originalSha256: z
			.string()
			.regex(/^[0-9a-f]{64}$/)
			.nullable(),
		repair: text.nullable(),
		note: text.nullable(),
	})
	.refine(
		({origin, originalSha256, publicSources}) =>
			publicSources?.length || (origin === 'hand-made' && originalSha256 === null),
		{
			path: ['publicSources'],
			error: 'A rewritten file or a hash needs a public source (apps/api/docs/import-test-files.md, "Rewriting a public file")',
		},
	);

type SourceRecord = z.infer<typeof sourceRecord>;

export type ExpectedStatement = Omit<NormalizedStatement, 'format' | 'bank' | 'layout' | 'servicerBic'> & {
	layout?: string | null;
	bank?: string;
	servicerBic?: string;
};

type ExpectedRead = {format: StatementFormat; files?: number; statements: ExpectedStatement[]};

export type ImportFile = {id: string; bytes: Buffer; source: SourceRecord; expected: ExpectedRead | null};

export type ReadImportFile = ImportFile & {expected: ExpectedRead};

export function importFileIds(): string[] {
	const files = readdirSync(ROOT, {recursive: true, withFileTypes: true}).filter((entry) => entry.isFile());
	return [...new Set(files.map(({parentPath}) => relative(ROOT, parentPath)))].sort();
}

export function loadImportFile(id: string): ImportFile {
	const names = readdirSync(join(ROOT, id));
	const read = (name: string) => readFileSync(join(ROOT, id, name));
	const [file, ...others] = names.filter((name) => ![SOURCE, EXPECTED, REWRITE].includes(name));
	if (!file || others.length > 0) throw new Error(`${id} holds ${others.length + (file ? 1 : 0)} files, not one`);
	if (!names.includes(SOURCE)) throw new Error(`${id} has no ${SOURCE}`);
	const source = sourceRecord.safeParse(JSON.parse(read(SOURCE).toString('utf8')));
	if (!source.success) throw new Error(`${id}/${SOURCE}: ${z.prettifyError(source.error)}`);
	const isRewritten = source.data.origin === 'rewritten';
	if (isRewritten !== names.includes(REWRITE) || (isRewritten && !source.data.originalSha256))
		throw new Error(
			`${id} needs a ${REWRITE} and an originalSha256 when it is rewritten, and no other file has a ${REWRITE}`,
		);
	if (!isFolderOf(source.data.bank, id)) throw new Error(`${id} is not a folder of bank ${source.data.bank}`);
	if ((source.data.read === 'built-in') !== names.includes(EXPECTED))
		throw new Error(`${id} needs an ${EXPECTED} exactly when a built-in reader reads it`);
	return {
		id,
		bytes: read(file),
		source: source.data,
		expected: names.includes(EXPECTED) ? (JSON.parse(read(EXPECTED).toString('utf8')) as ExpectedRead) : null,
	};
}

export const statementFile = (id: string): Buffer => loadImportFile(id).bytes;

export function filesWispReads(): ReadImportFile[] {
	return importFileIds()
		.map(loadImportFile)
		.filter((file): file is ReadImportFile => file.expected !== null);
}

function isFolderOf(bank: string | null, id: string): boolean {
	const folders = id.split('/');
	if (bank === null) return folders.length === 2 && folders[0] === NO_BANK;
	const listed = BANK_LIST.find((candidate) => candidate.id === bank);
	const country = listed && (listed.country ?? listed.logoCountry)?.toLowerCase();
	return (
		folders.length === 3 &&
		folders[1] === bank &&
		(country ? folders[0] === country : /^[a-z]{2}$/.test(folders[0]))
	);
}
