import {syntheticEcbCsv} from '../../fixtures/ecb-rates.fixture';
import {enableFileImportE2e, enableQueuedJobsE2e} from '../../setup/e2e.setup';
import {ownerRows} from '../../utils/bank-import-data';
import {revolutStatement} from '../../utils/bank-import-files';
import {importFile} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableFileImportE2e();
enableQueuedJobsE2e();

const ECB_PATH = /\/D\.([A-Z]{3})\./;

describe('Bank imports in another currency', () => {
	jest.setTimeout(60_000);

	afterEach(() => jest.restoreAllMocks());

	it('converts imported rows into the reporting currency in the background, at the ECB rate of their day', async () => {
		const network = globalThis.fetch;
		jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
			const url = new URL(input instanceof Request ? input.url : input);
			const currency = ECB_PATH.exec(url.pathname)?.[1];
			if (!currency) return network(input, init);
			const {startPeriod, endPeriod} = Object.fromEntries(url.searchParams);
			return new Response(syntheticEcbCsv(currency, startPeriod, endPeriod));
		});
		const {id: ownerId, agent} = await createOwner();
		await agent.put('/reporting-currency').send({currency: 'EUR'}).expect(200);

		await importFile(
			agent,
			revolutStatement([
				['2026-09-03', '-10.00', 'EUR'],
				['2026-09-04', '-10.00', 'GBP'],
			]),
		);

		const converted = await waitFor(
			() => ownerRows(ownerId),
			(rows) => rows.every(({amountInBaseCurrency}) => amountInBaseCurrency !== null),
			20_000,
		);
		expect(
			converted.map(({currency, amountInBaseCurrency, baseAmountMethod, baseAmountRateDate}) => ({
				currency,
				amountInBaseCurrency,
				baseAmountMethod,
				baseAmountRateDate,
			})),
		).toEqual([
			expect.objectContaining({currency: 'EUR', amountInBaseCurrency: '-10.00', baseAmountMethod: 'SAME'}),
			{
				currency: 'GBP',
				amountInBaseCurrency: '-12.50',
				baseAmountMethod: 'ECB',
				baseAmountRateDate: '2026-09-04',
			},
		]);
	});
});
