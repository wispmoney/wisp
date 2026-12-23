import type {NormalizedRow, StatementBalance} from '@modules/file-import/parsers/parse-result';

import {enableFileImportE2e} from '../setup/e2e.setup';
import {importTables, ownerRows} from './bank-import-data';
import {ExpectedStatement, ReadImportFile, filesWispReads} from './import-files';
import {importFile} from './import-utils';
import {createOwner} from './owner';

type StoredAccount = {iban: string | null; currency: string; balance: string | null; rows: NormalizedRow[]};

// apps/api/docs/file-import.md, "Balances": rows give a balance only on a day whose last balance is unambiguous.
const NO_UNAMBIGUOUS_DAY = ['lt/revolut/csv-one-day-cancelling'];

const inOrder = <T>(values: readonly T[]): T[] =>
	[...values].sort((left, right) => (JSON.stringify(left) < JSON.stringify(right) ? -1 : 1));

const withoutPadding = (stored: string | null) => stored && stored.replace(/(\.\d\d\d*?)0+$/, '$1');

const singleSpaced = (text: string | null) => text && text.replace(/\s+/g, ' ');

const DESCRIPTION_LENGTH = 500;

const asStored = (row: NormalizedRow): NormalizedRow => ({
	...row,
	amount: withoutPadding(row.amount)!,
	counterpartyName: singleSpaced(row.counterpartyName),
	description: singleSpaced(row.description)?.slice(0, DESCRIPTION_LENGTH) ?? null,
	remittanceInformation: singleSpaced(row.remittanceInformation),
});

function statedBalance({closingBalance, rows}: ExpectedStatement): StatementBalance | null {
	if (closingBalance || rows.length === 0) return closingBalance;
	const [first, last] = [rows[0], rows.at(-1)!];
	const {bookingDate, balanceAfter} = first.bookingDate! > last.bookingDate! ? first : last;
	return balanceAfter === null ? null : {date: bookingDate!, amount: balanceAfter};
}

function accountsIn({id, expected}: ReadImportFile): StoredAccount[] {
	const accounts = new Map<string, ExpectedStatement[]>();
	for (const statement of expected.statements) {
		const {accountIban, accountOtherId, accountCurrency} = statement;
		const key = JSON.stringify([accountIban ?? accountOtherId, accountCurrency]);
		accounts.set(key, [...(accounts.get(key) ?? []), statement]);
	}
	return inOrder(
		[...accounts.values()].map((statements) => {
			const latest = statements
				.flatMap((statement) => statedBalance(statement) ?? [])
				.reduce<StatementBalance | null>(
					(newest, balance) => (newest && newest.date > balance.date ? newest : balance),
					null,
				);
			return {
				iban: statements[0].accountIban,
				currency: statements[0].accountCurrency,
				balance: NO_UNAMBIGUOUS_DAY.includes(id) ? null : (latest?.amount ?? null),
				rows: inOrder(statements.flatMap(({rows}) => rows.map(asStored))),
			};
		}),
	);
}

async function storedAccounts(ownerId: string): Promise<StoredAccount[]> {
	const [accounts, rows] = await Promise.all([
		importTables().bankAccounts.findBy({bankConnection: {accountId: ownerId}}),
		ownerRows(ownerId),
	]);
	return inOrder(
		accounts.map(({id, iban, currency, currentBalanceAmount}) => ({
			iban,
			currency,
			balance: withoutPadding(currentBalanceAmount),
			rows: inOrder(
				rows
					.filter(({bankAccountId}) => bankAccountId === id)
					.map((row) => ({
						bookingDate: row.bookingDate,
						valueDate: row.valueDate,
						transactionDate: row.transactionDate,
						amount: withoutPadding(row.amount)!,
						creditDebitIndicator: row.creditDebitIndicator as NormalizedRow['creditDebitIndicator'],
						currency: row.currency,
						balanceAfter: withoutPadding(row.balanceAfterAmount),
						bankReference: row.entryReference,
						counterpartyName: row.counterpartyName,
						counterpartyIban: row.counterpartyIban,
						remittanceInformation: row.remittanceInformation,
						description: row.description,
						bankTransactionCode: row.bankTransactionCode,
						bankTransactionSubCode: row.bankTransactionSubCode,
						referenceNumber: row.referenceNumber,
					})),
			),
		})),
	);
}

export function importTestFiles({part, of: parts}: {part: number; of: number}): void {
	enableFileImportE2e();

	describe(`Importing the bank files Wisp reads by itself, part ${part} of ${parts}`, () => {
		jest.setTimeout(60_000);

		const files = filesWispReads().filter((_, index) => index % parts === part - 1);

		it.concurrent.each(files.map((file) => [file.id, file] as const))(
			'stores the transactions and balances of %s once, however often it is uploaded',
			async (_, file) => {
				const owner = await createOwner();
				const accounts = accountsIn(file);
				const rowsCount = accounts.flatMap(({rows}) => rows).length;

				const first = await importFile(owner.agent, file.bytes);

				expect(first.body).toMatchObject({rowsParsed: rowsCount, rowsAdded: rowsCount, rowsDoubtful: 0});
				expect(await storedAccounts(owner.id)).toEqual(accounts);

				const second = await importFile(owner.agent, file.bytes);

				expect(second.body).toMatchObject({rowsAdded: 0, rowsAlreadyPresent: rowsCount, rowsDoubtful: 0});
				expect(await storedAccounts(owner.id)).toEqual(accounts);
			},
		);
	});
}
