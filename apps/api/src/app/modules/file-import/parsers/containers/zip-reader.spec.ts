import {deflateRawSync} from 'node:zlib';

import {createZip} from '../../../../../../test/fixtures/statement-file.fixture';
import {ParseRefusal} from '../parse-result';
import {isZip, readZipEntries, zipEntryNames} from './zip-reader';

const LIMITS = {maxEntries: 10, maxUnpackedBytes: 1000};
const text = (entries: {name: string; content: Buffer}[]) =>
	entries.map(({name, content}) => ({name, content: content.toString()}));

describe('zip reader', () => {
	it('recognises an archive by its first record, an empty archive included', () => {
		expect(isZip(createZip([{name: 'a.xml', content: 'a'}]))).toBe(true);
		expect(isZip(createZip([]))).toBe(true);
		expect(isZip(Buffer.from('Date,Amount\n'))).toBe(false);
		expect(isZip(Buffer.from('PK'))).toBe(false);
	});

	it('reads stored and deflated entries, leaving out folders and the entries not selected', () => {
		const archive = createZip([
			{name: 'statements/', content: ''},
			{name: 'statements/a.xml', content: 'first', method: 0},
			{name: 'statements/b.xml', content: 'second'},
			{name: 'notes.txt', content: 'skip me'},
		]);

		expect(zipEntryNames(archive)).toEqual(['statements/a.xml', 'statements/b.xml', 'notes.txt']);
		expect(text(readZipEntries(archive, LIMITS, (name) => name.endsWith('.xml')))).toEqual([
			{name: 'statements/a.xml', content: 'first'},
			{name: 'statements/b.xml', content: 'second'},
		]);
	});

	it('counts every file against the entry limit, selected or not, and folders against none', () => {
		const files = Array.from({length: 3}, (_, index) => ({name: `${index}.xml`, content: 'x'}));

		expect(
			readZipEntries(createZip([{name: 'a/', content: ''}, ...files]), {...LIMITS, maxEntries: 3}),
		).toHaveLength(3);
		expect(() => readZipEntries(createZip(files), {...LIMITS, maxEntries: 2}, () => false)).toThrow(
			new ParseRefusal('too_many_files'),
		);
	});

	it('stops unpacking at the byte budget across entries, whatever sizes the headers declare', () => {
		const entries = [
			{name: 'a.xml', content: 'a'.repeat(600), declaredSize: 10},
			{name: 'b.xml', content: 'b'.repeat(600), method: 0 as const, declaredSize: 10},
		];

		expect(() => readZipEntries(createZip(entries), LIMITS)).toThrow(new ParseRefusal('archive_too_large'));
		expect(() =>
			readZipEntries(createZip([{...entries[0], deflated: deflateRawSync('a'.repeat(2000))}]), LIMITS),
		).toThrow(new ParseRefusal('archive_too_large'));
	});

	it('refuses an entry whose checksum does not match its content', () => {
		expect(() => readZipEntries(createZip([{name: 'a.xml', content: 'a', crc: 1}]))).toThrow(
			new ParseRefusal('parse_failed'),
		);
	});

	const CENTRAL_DIRECTORY = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
	it.each([
		{
			name: 'an encrypted entry',
			archive: () => {
				const zip = createZip([{name: 'a.xml', content: 'a'}]);
				zip.writeUInt16LE(0x1, zip.indexOf(CENTRAL_DIRECTORY) + 8);
				return zip;
			},
		},
		{
			name: 'an unknown compression method',
			archive: () => {
				const zip = createZip([{name: 'a.xml', content: 'a', method: 0}]);
				zip.writeUInt16LE(12, zip.indexOf(CENTRAL_DIRECTORY) + 10);
				return zip;
			},
		},
		{
			name: 'ZIP64 markers',
			archive: () => {
				const zip = createZip([{name: 'a.xml', content: 'a'}]);
				zip.writeUInt32LE(0xffffffff, zip.length - 22 + 16);
				return zip;
			},
		},
	])('refuses $name', ({archive}) => {
		expect(() => readZipEntries(archive())).toThrow(new ParseRefusal('parse_failed'));
	});

	it('refuses bytes with no end record, and a directory that points past it', () => {
		const truncated = createZip([{name: 'a.xml', content: 'a'}]);
		const pastTheEnd = Buffer.from(truncated);
		pastTheEnd.writeUInt32LE(pastTheEnd.length, pastTheEnd.length - 22 + 16);

		expect(() => readZipEntries(truncated.subarray(0, truncated.length - 1))).toThrow(
			new ParseRefusal('parse_failed'),
		);
		expect(() => readZipEntries(pastTheEnd)).toThrow(new ParseRefusal('parse_failed'));
	});
});
