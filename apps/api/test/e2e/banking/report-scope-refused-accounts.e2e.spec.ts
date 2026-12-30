import {BANK_CONNECTION_ERROR_MESSAGES, REPORT_ERROR_MESSAGES} from '@wisp/contracts';

import {bankRow} from '../../utils/bank-rows';
import {createOwner} from '../../utils/owner';
import {BALANCE_TREND, SCOPED_READS} from '../../utils/report-utils';

type Accounts = {shown: string; hidden: string; stranger: string};

const UNREPORTABLE: Array<[input: string, account: keyof Accounts, status: number, refusal: object]> = [
	[
		'another owner’s account',
		'stranger',
		404,
		{
			statusCode: 404,
			code: 'bank_account_not_found',
			message: BANK_CONNECTION_ERROR_MESSAGES.bank_account_not_found,
		},
	],
	[
		'a hidden account',
		'hidden',
		400,
		{
			statusCode: 400,
			code: 'hidden_account_in_report',
			message: REPORT_ERROR_MESSAGES.hidden_account_in_report,
		},
	],
];

describe('Accounts a report scope refuses', () => {
	it.each(
		SCOPED_READS.flatMap(([read, url]) =>
			UNREPORTABLE.map(([input, account, status, refusal]) => ({read, input, url, account, status, refusal})),
		),
	)(
		'refuses $input for the $read, beside a shown account and alone unless it is the balance trend',
		async ({url, account, status, refusal}) => {
			const {agent, bankData} = await createOwner({
				bankData: [
					{
						accounts: [
							{transactions: [bankRow('2026-10-02', '-30.00', {description: 'Example Market'})]},
							{hidden: true},
						],
					},
				],
			});
			const [shown, hidden] = bankData[0].bankAccounts;
			const other = await createOwner({bankData: [{accounts: [{}]}]});
			const accounts: Accounts = {
				shown: shown.id,
				hidden: hidden.id,
				stranger: other.bankData[0].bankAccounts[0].id,
			};
			const readOf = (...chosen: string[]) =>
				agent.get(
					`${url}&scope[countThrough]=commonCoveredDay&${chosen.map((id) => `scope[bankAccountIds][]=${id}`).join('&')}`,
				);

			expect((await readOf(accounts.shown, accounts[account]).expect(status)).body).toEqual(refusal);
			if (account === 'hidden' && url.startsWith(BALANCE_TREND)) return;
			expect((await readOf(accounts[account]).expect(status)).body).toEqual(refusal);
		},
	);
});
