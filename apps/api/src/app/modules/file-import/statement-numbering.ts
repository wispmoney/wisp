import type {BankImport} from './bank-import.entity';
import type {StatementFormat} from './parsers/parse-result';

export function statementNumbering(format: StatementFormat, layout: string | null): string {
	return layout ? `${format}:${layout}` : format;
}

export function importNumbering({format, layout}: BankImport): string | null {
	return format === 'mixed' ? null : statementNumbering(format, layout);
}
