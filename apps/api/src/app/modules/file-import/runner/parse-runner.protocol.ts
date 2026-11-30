import type {CsvLayout} from '../parsers/csv-layout';
import type {NormalizedStatement, ParseRefusalCode, ParseRunnerOutput} from '../parsers/parse-result';
import type {TableSample} from '../parsers/table-sample';

/** The request line before the file's bytes: the owner's saved layouts fit easily. */
export const MAX_REQUEST_BYTES = 1024 * 1024;

export type ParseChildRequest =
	{mode: 'parse'; layouts: CsvLayout[]} | {mode: 'sample'} | {mode: 'preview'; layout: CsvLayout};

export type SampleChildOutput = {ok: true; sample: TableSample} | {ok: false; code: ParseRefusalCode};

export type PreviewChildOutput =
	| {ok: true; statements: NormalizedStatement[]; dateCheck: {written: string; date: string} | null}
	| {ok: false; code: ParseRefusalCode | 'layout_not_mappable'};

export type ParseChildOutput = ParseRunnerOutput | SampleChildOutput | PreviewChildOutput;
