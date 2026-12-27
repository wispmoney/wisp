import type {NormalizedStatement, ParseRefusalCode, ParseRunnerOutput} from '../parsers/parse-result';
import type {CsvLayout} from '../parsers/tables/csv-layout';
import type {CsvLayoutRead} from '../parsers/tables/csv-layout-reader';
import type {TableSample} from '../parsers/tables/table-sample';

export const MAX_REQUEST_BYTES = 1024 * 1024;

export type ParseChildRequest =
	{mode: 'parse'; layouts: CsvLayout[]} | {mode: 'sample'} | {mode: 'preview'; layout: CsvLayout};

export type SampleChildOutput = {ok: true; sample: TableSample} | {ok: false; code: ParseRefusalCode};

export type PreviewChildOutput =
	| ({
			ok: true;
			statements: NormalizedStatement[];
			dateExample: NonNullable<CsvLayoutRead['dateExample']>;
	  } & Pick<CsvLayoutRead, 'dateCheck' | 'endsInAmount'>)
	| {ok: false; code: ParseRefusalCode};

export type ParseChildOutput = ParseRunnerOutput | SampleChildOutput | PreviewChildOutput;
