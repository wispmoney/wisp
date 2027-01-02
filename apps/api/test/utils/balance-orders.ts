import type {BankBalanceTrend} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

import {type Stated, camt053, exampleNlIban, statementOf} from '../fixtures/statement-file.fixture';
import {type BankDays, linkBank} from './account-join';
import {importTables, setBalance} from './bank-import-data';
import type {connectedBank} from './bank-syncs';
import {importFile} from './import-utils';
import {createOwner} from './owner';
import {BALANCE_TREND} from './report-utils';
import {everyWayToSplit} from './upload-orders';

export type Source = {file: Stated} | {bank: BankDays};
export type Expected = Record<string, string | null>;
type Way = {iban: string; uploads: Source[][]};

export const file = (stated: Stated): Source => ({file: stated});
export const statement = (opens: Stated['opens'], closes: Stated['closes'], rows: Stated['rows']) =>
	file({opens, closes, rows});
export const bank = (days: BankDays): Source => ({bank: days});

export const daysOf = (from: string, to: string) => ({interval: 'day', from, to});

export async function trendOf(
	agent: TestAgent,
	range: {interval: string; from: string; to: string},
	asOf = '2026-10-18',
) {
	const {body} = await agent
		.get(BALANCE_TREND)
		.query({...range, asOf})
		.expect(200);
	return (body as BankBalanceTrend).periods;
}

export async function balancesOn(agent: TestAgent, days: string[], asOf?: string): Promise<Expected> {
	const found: Expected = {};
	for (const day of days) found[day] = (await trendOf(agent, daysOf(day, day), asOf))[0]?.total ?? null;
	return found;
}

export async function expectSameOnceRemoved(
	{agent, remove}: Pick<Awaited<ReturnType<typeof connectedBank>>, 'agent' | 'remove'>,
	expected: Expected,
) {
	const linked = await balancesOn(agent, Object.keys(expected));
	await remove().expect(204);
	expect({linked, removed: await balancesOn(agent, Object.keys(expected))}).toEqual({
		linked: expected,
		removed: expected,
	});
}

export async function addSources(agent: TestAgent, ways: Way[]) {
	const rounds = Math.max(...ways.map(({uploads}) => uploads.length));
	for (let round = 0; round < rounds; round++) {
		const added = ways.flatMap(({iban, uploads}) => (uploads[round] ?? []).map((source) => ({iban, source})));
		const statements = added.flatMap(({iban, source}) =>
			'file' in source ? [statementOf(source.file, {iban})] : [],
		);
		if (statements.length > 0) await importFile(agent, Buffer.from(camt053(statements)));
		for (const {iban, source} of added) if ('bank' in source) await linkBank(agent, iban, source.bank);
	}
}

export async function balancesInEveryOrder(sources: Source[], days: string[], entered?: string) {
	const {id: ownerId, agent} = await createOwner();
	const ways = everyWayToSplit(sources, (source) => 'file' in source).map((uploads, index) => ({
		uploads,
		iban: exampleNlIban(index + 1),
	}));
	const usesBank = sources.some((source) => 'bank' in source);
	for (const together of usesBank ? ways.map((way) => [way]) : [ways]) await addSources(agent, together);
	const readAccounts = () =>
		importTables().bankAccounts.find({
			where: {bankConnection: {accountId: ownerId}},
			relations: {bankConnection: true},
		});
	if (entered)
		for (const {id, bankConnection} of await readAccounts())
			await setBalance(agent, bankConnection.id, id, entered).expect(200);
	const accounts = await readAccounts();
	const trends = await Promise.all(days.map((day) => trendOf(agent, daysOf(day, day))));

	return ways.map(({uploads, iban}) => {
		const {id, currentBalanceAmount} = accounts.find((account) => account.iban === iban)!;
		const balances = trends.flatMap((periods) =>
			periods.map(({end, accounts: rows}) => [end, rows.find((row) => row.id === id)?.ownBalance]),
		);
		return {
			order: uploads.map((upload) => upload.map((source) => sources.indexOf(source))).join(' then '),
			today: Number(currentBalanceAmount),
			balances: Object.fromEntries(balances) as Expected,
		};
	});
}
