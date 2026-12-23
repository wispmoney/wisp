import {Injectable} from '@nestjs/common';

import {CsvLayout} from '../parsers/tables/csv-layout';
import {
	ParseOutcome,
	PreviewOutcome,
	SampleOutcome,
	parseChildArgs,
	parseInChild,
	previewInChild,
	sampleInChild,
} from './parse-runner';

@Injectable()
export class ParseRunnerService {
	private readonly args = parseChildArgs();

	parse(bytes: Buffer, owned: readonly CsvLayout[] = []): Promise<ParseOutcome> {
		return parseInChild(bytes, {args: this.args}, owned);
	}

	sample(bytes: Buffer): Promise<SampleOutcome> {
		return sampleInChild(bytes, {args: this.args});
	}

	preview(bytes: Buffer, layout: CsvLayout): Promise<PreviewOutcome> {
		return previewInChild(bytes, layout, {args: this.args});
	}
}
