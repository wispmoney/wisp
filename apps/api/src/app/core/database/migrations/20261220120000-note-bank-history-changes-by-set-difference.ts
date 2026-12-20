import {MigrationInterface, QueryRunner} from 'typeorm';

import {
	PAIRED_CHANGED_ROWS,
	UNTRACKED,
	noteBankHistoryChangeFunction,
} from '../migration-support/bank-history-change-function';

// PostgreSQL: PL/pgSQL keeps the first plan of a parameterless query, and a plan made for a one-row transition table
// joins the old and new rows of every later update in a nested loop.
const DIFFERING_ROWS = `SELECT (differing."row" ->> 'bankAccountId')::uuid AS "bankAccountId"
						FROM ((SELECT to_jsonb(old_row) - ${UNTRACKED} AS "row" FROM old_rows old_row
							EXCEPT SELECT to_jsonb(new_row) - ${UNTRACKED} FROM new_rows new_row)
							UNION (SELECT to_jsonb(new_row) - ${UNTRACKED} FROM new_rows new_row
							EXCEPT SELECT to_jsonb(old_row) - ${UNTRACKED} FROM old_rows old_row)) differing`;

export class NoteBankHistoryChangesBySetDifference20261220120000 implements MigrationInterface {
	name = 'NoteBankHistoryChangesBySetDifference20261220120000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_transactions')) || !(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(noteBankHistoryChangeFunction(DIFFERING_ROWS));
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_transactions')) || !(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(noteBankHistoryChangeFunction(PAIRED_CHANGED_ROWS));
	}
}
