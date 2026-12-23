import {DataSource} from 'typeorm';

import {BankTransactionFxRate} from '@modules/banking/amount-conversion/bank-transaction-fx-rate.entity';

import {getApp} from '../setup/e2e.setup';

export function fxRates() {
	return getApp().get(DataSource).getRepository(BankTransactionFxRate);
}

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route stores no exchange rates, so the ones an earlier run fetched are set here.
export async function haveRates(currency: string, rates: Record<string, string>): Promise<void> {
	await fxRates().upsert(
		Object.entries(rates).map(([rateDate, rateToEur]) => ({
			currency,
			rateDate,
			rateToEur,
			provider: 'ECB' as const,
		})),
		['currency', 'rateDate'],
	);
}
