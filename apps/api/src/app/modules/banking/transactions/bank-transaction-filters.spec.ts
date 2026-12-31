import type {BankTransactionFilter} from '@wisp/contracts';

import {applyBankTransactionFilters, resolveTransactionFilter} from './bank-transaction-filters';

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
const SERIES_KEY = '0123456789abcdef'.repeat(2);
const PAYMENT_IDS = ['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'];

const recurringSeriesService = {
	findTransactionIds: (accountId: string, seriesKey: string) =>
		Promise.resolve(accountId === ACCOUNT_ID && seriesKey === SERIES_KEY ? PAYMENT_IDS : []),
};

const acceptedByApply = (filter: Parameters<typeof applyBankTransactionFilters>[1]) => filter;

describe('resolveTransactionFilter', () => {
	it('turns the recurring payment a filter names into its transactions, which applying the filter requires', async () => {
		const filter: BankTransactionFilter = {recurringSeriesKey: SERIES_KEY, cashFlows: ['SPENDING']};
		// @ts-expect-error -- A filter that names a recurring payment can't be applied before its transactions are looked up.
		acceptedByApply(filter);

		const resolved = acceptedByApply(await resolveTransactionFilter(recurringSeriesService, ACCOUNT_ID, filter));

		expect(resolved).toEqual({cashFlows: ['SPENDING'], recurringTransactionIds: PAYMENT_IDS});
	});
});
