import {BANK_EXPORT_PLACES, BANK_IMPORT_FORMATS, BANK_LIST} from '@wisp/contracts';

import {filesWispReads, importFileIds, loadImportFile} from '../../../../../../test/utils/import-files';
import {CSV_LAYOUTS} from './csv-layouts';
import {WISP_EXPORT_LAYOUT} from './layouts/wisp-export';

const VERIFIED_WITHOUT_REWRITTEN_FILE = {
	revolut: 'no public export to rewrite; its hand-made files follow the layout of a real one',
};

describe('the bank list and the built-in readers', () => {
	const layoutIds = CSV_LAYOUTS.map(({id}) => id);
	const verified = BANK_LIST.filter(({status}) => status === 'verified');

	it('names for every verified bank at least one reader, each an existing built-in layout or standard format', () => {
		const standardFormats: readonly string[] = BANK_IMPORT_FORMATS.filter(
			(format) => format !== 'csv' && format !== 'mixed',
		);
		const problems = verified.flatMap((bank) => [
			...(bank.layouts.length + bank.formats.length === 0 ? [`${bank.id} names no reader`] : []),
			...bank.layouts
				.filter((id) => !layoutIds.includes(id))
				.map((id) => `${bank.id} names missing layout ${id}`),
			...bank.formats
				.filter((format) => !standardFormats.includes(format))
				.map((format) => `${bank.id} names unknown format ${format}`),
		]);
		expect(verified.length).toBeGreaterThan(0);
		expect(problems).toEqual([]);
	});

	it("lists every built-in layout under a verified bank, except the layout of Wisp's own export", () => {
		const listed = new Set(verified.flatMap(({layouts}) => layouts));
		expect(layoutIds.filter((id) => !listed.has(id))).toEqual([WISP_EXPORT_LAYOUT.id]);
	});

	it('gives every import file a source record that names its bank and how it is read', () => {
		const problems = importFileIds().flatMap((id) => {
			try {
				loadImportFile(id);
				return [];
			} catch (error) {
				return [(error as Error).message];
			}
		});
		expect(problems).toEqual([]);
	});

	it('gives every built-in layout an import file it reads', () => {
		const read = new Set(filesWispReads().flatMap(({expected}) => expected.statements.map(({layout}) => layout)));
		expect(layoutIds.filter((id) => !read.has(id))).toEqual([]);
	});

	it('gives every verified bank a file rewritten from a public export, read by one of its readers', () => {
		const rewritten = filesWispReads().filter(({source}) => source.origin === 'rewritten');
		const proven = ({id, layouts, formats}: (typeof verified)[number]) =>
			rewritten.some(
				({source, expected}) =>
					source.bank === id &&
					(formats.some((format) => format === expected.format) ||
						expected.statements.some(({layout}) => layout && layouts.includes(layout))),
			);
		const unproven = verified.filter((bank) => !proven(bank)).map(({id}) => id);
		expect(unproven).toEqual(Object.keys(VERIFIED_WITHOUT_REWRITTEN_FILE));
	});

	it('names readers only for verified banks', () => {
		const unverifiedWithReaders = BANK_LIST.filter(
			({status, layouts, formats}) => status === 'unverified' && layouts.length + formats.length > 0,
		).map(({id}) => id);
		expect(unverifiedWithReaders).toEqual([]);
	});

	it('gives every listed bank a unique id, numbered export steps and the file to choose', () => {
		const ids = BANK_LIST.map(({id}) => id);
		expect(new Set(ids).size).toBe(ids.length);
		const withoutSteps = BANK_LIST.filter(
			({exportSteps}) =>
				exportSteps.file === '' ||
				!BANK_EXPORT_PLACES.some((place) => exportSteps[place]?.length) ||
				BANK_EXPORT_PLACES.some((place) => exportSteps[place]?.length === 0),
		).map(({id}) => id);
		expect(withoutSteps).toEqual([]);
	});
});
