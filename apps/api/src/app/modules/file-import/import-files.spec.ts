import {AccountStore, TRUTH_NO_ACCOUNT, compareBalances} from '../../../../test/corpus/import-corpus';
import {ExpectedStatement, filesWispReads} from '../../../../test/utils/import-files';
import {parseFile} from './parsers/parse-file';
import {StatementBalance} from './parsers/parse-result';

// apps/api/docs/file-import.md, "Balances": rows give a balance only on a day whose last balance is unambiguous.
const NO_UNAMBIGUOUS_DAY = ['lt/revolut/csv-one-day-cancelling'];

function statedBalance({closingBalance, rows}: ExpectedStatement): StatementBalance | null {
	if (closingBalance || rows.length === 0) return closingBalance;
	const [first, last] = [rows[0], rows.at(-1)!];
	const {bookingDate, balanceAfter} = first.bookingDate! > last.bookingDate! ? first : last;
	return balanceAfter === null ? null : {date: bookingDate!, amount: balanceAfter};
}

function lastStatedBalances(statements: readonly ExpectedStatement[]): Record<string, string> {
	const stated = statements.flatMap((statement) => {
		const balance = statedBalance(statement);
		const account = statement.accountIban ?? statement.accountOtherId ?? TRUTH_NO_ACCOUNT;
		return balance ? [{...balance, key: `${account}|${statement.accountCurrency}`}] : [];
	});
	stated.sort((left, right) => left.date.localeCompare(right.date));
	return Object.fromEntries(stated.map(({key, amount}) => [key, amount]));
}

describe('the import files Wisp reads by itself', () => {
	it.each(filesWispReads())(
		'$id adds each row once however often it is imported, and leaves the balance it states',
		({id, bytes, expected}) => {
			const {statements} = parseFile(bytes);
			const store = new AccountStore();
			const stated = NO_UNAMBIGUOUS_DAY.includes(id) ? {} : lastStatedBalances(expected.statements);

			const added = [store.importDrop(statements), store.importDrop(statements)];

			expect(added).toEqual([expected.statements.flatMap(({rows}) => rows).length, 0]);
			expect(compareBalances(store.balances(), stated).wrong).toEqual([]);
			expect([...store.balances().values()].filter((balance) => balance !== null)).toHaveLength(
				Object.keys(stated).length,
			);
		},
	);
});
