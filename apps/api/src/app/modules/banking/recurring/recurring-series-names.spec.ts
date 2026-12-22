import {MAY_TO_OCT, monthly, payment} from '../../../../../test/fixtures/recurring-candidate.fixture';
import {detectRecurringSeries} from './recurring-series-detection';

const TODAY = '2026-10-17';

describe('detectRecurringSeries', () => {
	it('current naming period: prices every interleaved linked name', () => {
		const amounts = ['50.00', '25.00', '100.00', '75.00', '40.00', '60.00'];
		const rows = amounts.map((amount, index) =>
			payment(`2026-${String(index + 7).padStart(2, '0')}-10`, amount, {
				merchantKey: `EXPENSE:example interleaved name ${index % 3}`,
				recurringPayeeKey: 'EXPENSE:automatic-recurring:example-interleaved',
			}),
		);

		expect(detectRecurringSeries(rows, '2027-01-10')).toEqual([
			expect.objectContaining({
				amountKind: 'VARIABLE',
				typicalAmount: '55.00',
				monthlyEquivalent: 5500n,
				nextExpectedDate: '2027-01-10',
				status: 'ACTIVE',
				transactionIds: rows.map(({id}) => id),
				restartTransactionIds: [],
			}),
		]);
	});

	it('current naming period: retains an established variable stream after a long fixed history', () => {
		const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-long-history';
		const previous = Array.from({length: 24}, (_, index) =>
			payment(new Date(Date.UTC(2024, index + 6, 3)).toISOString().slice(0, 10), '16.00', {
				merchantKey: 'EXPENSE:example historical name',
				recurringPayeeKey,
			}),
		);
		const current = ['50.00', '25.00', '100.00', '75.00'].map((amount, index) =>
			payment(`2026-${String(index + 7).padStart(2, '0')}-10`, amount, {
				merchantKey: `EXPENSE:example current name ${index % 2}`,
				recurringPayeeKey,
			}),
		);
		expect(detectRecurringSeries(current, '2026-11-10')).toEqual([
			expect.objectContaining({amountKind: 'VARIABLE', typicalAmount: '62.50', monthlyEquivalent: 6250n}),
		]);
		expect(detectRecurringSeries([...previous, ...current], '2026-11-10')).toEqual([
			expect.objectContaining({
				amountKind: 'VARIABLE',
				typicalAmount: '62.50',
				monthlyEquivalent: 6250n,
				nextExpectedDate: '2026-11-10',
				status: 'ACTIVE',
				transactionIds: [...previous, ...current].map(({id}) => id),
			}),
		]);
		const returned = payment('2026-11-10', '50.00', {
			merchantKey: previous[0].merchantKey,
			recurringPayeeKey,
		});
		expect(detectRecurringSeries([...previous, ...current, returned], '2026-11-10')).toEqual([
			expect.objectContaining({
				amountKind: 'VARIABLE',
				typicalAmount: '50.00',
				monthlyEquivalent: 5000n,
				nextExpectedDate: '2026-12-10',
				status: 'ACTIVE',
				transactionIds: [...previous, ...current, returned].map(({id}) => id),
			}),
		]);
	});

	describe.each([6, 24, 60])('established period after %i historical payments', (oldCount) => {
		it.each(['VARIABLE', 'FIXED'] as const)('continues %s pricing when an older name returns', (amountKind) => {
			const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-returning-label';
			const previous = Array.from({length: oldCount}, (_, index) =>
				payment(new Date(Date.UTC(2026, 6 - oldCount + index, 3)).toISOString().slice(0, 10), '16.00', {
					merchantKey: 'EXPENSE:example returning historical label',
					recurringPayeeKey,
				}),
			);
			const amounts = amountKind === 'VARIABLE' ? ['50.00', '25.00', '100.00', '75.00'] : Array(4).fill('17.00');
			const current = amounts.map((amount, index) =>
				payment(`2026-${String(index + 7).padStart(2, '0')}-10`, amount, {
					merchantKey: `EXPENSE:example returning current label ${index % 2}`,
					recurringPayeeKey,
				}),
			);
			const original = detectRecurringSeries([...previous, ...current], '2026-11-10')[0];
			for (const day of ['10', '15', '16']) {
				const returned = payment(`2026-11-${day}`, amounts[0], {
					merchantKey: previous[0].merchantKey,
					recurringPayeeKey,
				});
				const following = ['2026-12-15', '2027-01-10'].map((date, index) =>
					payment(date, amounts[index + 1], {
						merchantKey: index === 0 ? current[1].merchantKey : previous[0].merchantKey,
						recurringPayeeKey,
					}),
				);
				const rows = [...previous, ...current, returned, ...following];
				const snapshot = structuredClone(rows);
				for (const reverse of [false, true]) {
					for (const count of [0, 1, 2]) {
						const recognized = rows.slice(0, previous.length + current.length + 1 + count);
						const input = reverse ? [...recognized].reverse() : recognized;
						expect(detectRecurringSeries(input, recognized.at(-1)!.date)).toEqual([
							expect.objectContaining({
								key: original.key,
								firstDate: previous[0].date,
								amountKind,
								typicalAmount: amountKind === 'VARIABLE' ? ['50.00', '50.00', '62.50'][count] : '17.00',
								monthlyEquivalent: amountKind === 'VARIABLE' ? [5000n, 2500n, 10000n][count] : 1700n,
								nextExpectedDate: ['2026-12-10', '2027-01-10', '2027-02-10'][count],
								transactionIds: recognized.map(({id}) => id),
								restartTransactionIds: [
									...original.restartTransactionIds,
									...(day === '16' ? [returned.id] : []),
								],
								status: 'ACTIVE',
							}),
						]);
					}
					const outlier = payment('2027-02-10', '175.00', {
						merchantKey: previous[0].merchantKey,
						recurringPayeeKey,
					});
					const input = [...rows, outlier];
					const [after] = detectRecurringSeries(reverse ? input.reverse() : input, outlier.date);
					expect(after).toMatchObject({
						key: original.key,
						amountKind,
						typicalAmount: amountKind === 'VARIABLE' ? '87.50' : '17.00',
						monthlyEquivalent: amountKind === 'VARIABLE' ? 17500n : 1700n,
					});
					expect(after.transactionIds).toEqual(expect.arrayContaining(rows.map(({id}) => id)));
				}
				expect(rows).toEqual(snapshot);
			}
		});
	});

	it.each(['account-1', 'account-2'])(
		'current naming period: keeps interleaved established obligations separate on %s',
		(bankAccountId) => {
			const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-interleaved-plans';
			const first = monthly(11, ['2030-04', '2030-05', '2030-06', '2030-08'], '27.00', {
				merchantKey: 'EXPENSE:example first plan',
				recurringPayeeKey,
			});
			const second = monthly(11, ['2030-07', '2030-09', '2030-10', '2030-11'], '64.00', {
				merchantKey: 'EXPENSE:example second plan',
				recurringPayeeKey,
				bankAccountId,
			});
			for (const rows of [[...first, ...second], [...second, ...first].reverse()]) {
				expect(detectRecurringSeries(rows, '2030-11-12')).toEqual([
					expect.objectContaining({transactionIds: first.map(({id}) => id), typicalAmount: '27.00'}),
					expect.objectContaining({transactionIds: second.map(({id}) => id), typicalAmount: '64.00'}),
				]);
			}
		},
	);

	describe.each(['account-1', 'account-2'])('complete naming period on %s', (bankAccountId) => {
		describe.each([2, 3])('with %i interleaved names', (nameCount) => {
			it.each([6, 24, 60])('is independent of %i older monthly payments', (oldCount) => {
				const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-complete-cohort';
				const previous = Array.from({length: oldCount}, (_, index) =>
					payment(new Date(Date.UTC(2026, 6 - oldCount + index, 3)).toISOString().slice(0, 10), '16.00', {
						merchantKey: 'EXPENSE:example former cohort',
						recurringPayeeKey,
						currency: 'GBP',
					}),
				);
				const amounts =
					nameCount === 2
						? ['50.00', '25.00', '100.00', '75.00']
						: ['50.00', '25.00', '100.00', '75.00', '40.00', '60.00'];
				const current = amounts.map((amount, index) => {
					const row = payment(`2026-${String(index + 7).padStart(2, '0')}-10`, amount, {
						merchantKey: `EXPENSE:example complete cohort ${index % nameCount}`,
						recurringPayeeKey,
						bankAccountId,
						currency: 'GBP',
					});
					return {...row, baseAmountCents: row.amountCents * 2n};
				});
				const due = nameCount === 2 ? '2026-11-10' : '2027-01-10';
				const expected = nameCount === 2 ? '62.50' : '55.00';
				const baseCost = nameCount === 2 ? 12500n : 11000n;
				const rows = [...previous, ...current];
				const snapshot = structuredClone(rows);
				const baseline = detectRecurringSeries(current, due);
				expect(baseline).toEqual([
					expect.objectContaining({
						amountKind: 'VARIABLE',
						typicalAmount: expected,
						monthlyEquivalent: baseCost,
						nextExpectedDate: due,
						status: 'ACTIVE',
						transactionIds: current.map(({id}) => id),
					}),
				]);
				for (const input of [rows, [...rows].reverse()]) {
					const [linked, ...rest] = detectRecurringSeries(input, due);
					expect(rest).toEqual([]);
					expect(linked).toMatchObject({
						key: detectRecurringSeries(previous, due)[0].key,
						amountKind: baseline[0].amountKind,
						typicalAmount: expected,
						monthlyEquivalent: baseCost,
						nextExpectedDate: due,
						status: 'ACTIVE',
						transactionIds: rows.map(({id}) => id),
						flags: [],
					});
					const next = {...current[0], id: 'example-complete-next', date: due};
					expect(detectRecurringSeries([...input, next], due)[0].restartTransactionIds).toEqual(
						linked.restartTransactionIds,
					);
					for (const missing of [previous[0].id, current[1].id]) {
						expect(
							detectRecurringSeries(
								input.map((row) => (row.id === missing ? {...row, baseAmountCents: null} : row)),
								due,
							)[0],
						).toMatchObject({
							typicalAmount: expected,
							monthlyEquivalent: null,
							transactionIds: linked.transactionIds,
						});
					}
				}
				expect(rows).toEqual(snapshot);
			});
		});
	});

	it('current naming period: retains a unique continuation alongside an independently recognized plan', () => {
		const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-independent-plan';
		const months = Array.from({length: 30}, (_, index) =>
			new Date(Date.UTC(2024, index + 6, 1)).toISOString().slice(0, 7),
		);
		const previous = monthly(3, months.slice(0, 24), '16.00', {
			merchantKey: 'EXPENSE:example previous plan',
			recurringPayeeKey,
		});
		const current = ['50.00', '25.00', '100.00', '75.00', '40.00', '60.00'].map((amount, index) =>
			payment(`${months[index + 24]}-10`, amount, {
				merchantKey: `EXPENSE:example changing plan ${index % 3}`,
				recurringPayeeKey,
				bankAccountId: 'account-2',
			}),
		);
		const parallel = monthly(24, months, '250.00', {
			merchantKey: 'EXPENSE:example independent plan',
			recurringPayeeKey,
			bankAccountId: 'account-3',
		});
		const irregular = ['2026-05-05', '2026-05-07', '2026-06-22', '2026-08-19', '2026-09-27'].map((date) =>
			payment(date, '11.00', {
				merchantKey: 'EXPENSE:example irregular plan',
				recurringPayeeKey,
				bankAccountId: 'account-4',
			}),
		);
		for (const input of [
			[...previous, ...current, ...parallel, ...irregular],
			[...irregular, ...parallel, ...current, ...previous].reverse(),
		]) {
			const result = detectRecurringSeries(input, '2027-01-10');
			expect(result).toHaveLength(2);
			expect(result).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						amountKind: 'VARIABLE',
						typicalAmount: '55.00',
						monthlyEquivalent: 5500n,
						transactionIds: [...previous, ...current].map(({id}) => id),
					}),
					expect.objectContaining({
						amountKind: 'FIXED',
						typicalAmount: '250.00',
						monthlyEquivalent: 25000n,
						transactionIds: parallel.map(({id}) => id),
					}),
				]),
			);
		}
	});

	it.each([
		['18.00', '42.00'],
		['42.00', '18.00'],
	])(
		'current naming period: keeps an established %s to %s price through an isolated outlier',
		(oldPrice, newPrice) => {
			const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-isolated-cohort';
			const previous = monthly(11, ['2026-01', '2026-02', '2026-03', '2026-04'], oldPrice, {
				merchantKey: 'EXPENSE:example previous price',
				recurringPayeeKey,
			});
			const current = monthly(11, ['2026-05', '2026-06', '2026-07'], newPrice, {
				merchantKey: 'EXPENSE:example current price',
				recurringPayeeKey,
			});
			const outlier = payment('2026-08-11', '175.00', {merchantKey: current[0].merchantKey, recurringPayeeKey});
			const rows = [...previous, ...current, outlier];
			for (const input of [rows, [...rows].reverse()]) {
				expect(detectRecurringSeries(input, '2026-08-12')).toEqual([
					expect.objectContaining({
						amountKind: 'FIXED',
						typicalAmount: newPrice,
						latestAmount: '175.00',
						monthlyEquivalent: current[0].amountCents,
						nextExpectedDate: '2026-09-11',
						flags: [],
						transactionIds: rows.map(({id}) => id),
					}),
				]);
			}
		},
	);

	it('current naming period: never pools unrecognized names across bank accounts', () => {
		const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-local-evidence';
		const previous = Array.from({length: 24}, (_, index) =>
			payment(new Date(Date.UTC(2024, index + 6, 3)).toISOString().slice(0, 10), '16.00', {
				merchantKey: 'EXPENSE:example local previous',
				recurringPayeeKey,
			}),
		);
		const current = ['50.00', '25.00', '100.00', '75.00'].map((amount, index) =>
			payment(`2026-${String(index + 7).padStart(2, '0')}-10`, amount, {
				merchantKey: `EXPENSE:example local current ${index % 2}`,
				recurringPayeeKey,
				bankAccountId: `account-${(index % 2) + 1}`,
			}),
		);
		const baseline = detectRecurringSeries(previous, '2026-11-10');
		for (const rows of [[...previous, ...current], [...current, ...previous].reverse()]) {
			expect(detectRecurringSeries(rows, '2026-11-10')).toEqual(baseline);
		}
	});

	it('linked names: joins name variants without rewriting candidates', () => {
		const rows = [
			...monthly(3, MAY_TO_OCT.slice(0, 3), '40.00', {merchantKey: 'EXPENSE:example cover old'}),
			...monthly(3, MAY_TO_OCT.slice(3), '68.00', {merchantKey: 'EXPENSE:example cover new'}),
		].map((row) => ({...row, recurringPayeeKey: 'EXPENSE:automatic-recurring:example-cover'}));
		const before = structuredClone(rows);

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({
				transactionIds: rows.map(({id}) => id),
				typicalAmount: '68.00',
				monthlyEquivalent: 6800n,
				status: 'ACTIVE',
			}),
		]);
		expect(rows).toEqual(before);
	});

	it.each(['merchant', 'account'])(
		'recurring continuity: keeps the latest established %s period current',
		(change) => {
			const previous = monthly(3, ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'], '16.00');
			const current = ['2026-07-15', '2026-08-11', '2026-09-09', '2026-10-07'].map((date) =>
				payment(date, '17.00', {
					...(change === 'merchant'
						? {merchantKey: 'EXPENSE:example current membership'}
						: {bankAccountId: 'account-2'}),
				}),
			);
			const rows = [...previous, ...current].map((row) => ({
				...row,
				recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
			}));

			expect(detectRecurringSeries(rows, '2026-11-13')).toEqual([
				expect.objectContaining({
					transactionIds: rows.map(({id}) => id),
					typicalAmount: '17.00',
					latestAmount: '17.00',
					monthlyEquivalent: 1700n,
					nextExpectedDate: '2026-11-10',
					status: 'ACTIVE',
					flags: ['LATE'],
					priceChange: null,
				}),
			]);
		},
	);

	describe.each(['forward', 'reverse'] as const)('current-stream input order: %s', (order) => {
		it.each([
			[
				'cross-account variable bills',
				['50.00', '25.00', '100.00', '75.00'],
				false,
				'account-2',
				'VARIABLE',
				'62.50',
				6250n,
			],
			[
				'cross-account alternating names',
				['17.00', '17.00', '17.00', '17.00'],
				true,
				'account-2',
				'FIXED',
				'17.00',
				1700n,
			],
			[
				'same-account variable alternating names',
				['50.00', '25.00', '100.00', '75.00'],
				true,
				'account-1',
				'VARIABLE',
				'62.50',
				6250n,
			],
			[
				'same-account fixed alternating names',
				['17.00', '17.00', '17.00', '17.00'],
				true,
				'account-1',
				'FIXED',
				'17.00',
				1700n,
			],
		] as const)(
			'recurring continuity: preserves the recognized current account stream for %s',
			(_label, amounts, alternateNames, bankAccountId, amountKind, typicalAmount, monthlyEquivalent) => {
				const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-current-stream';
				const previous = monthly(
					3,
					['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'],
					'16.00',
					{
						recurringPayeeKey,
					},
				);
				const current = ['2026-07', '2026-08', '2026-09', '2026-10'].map((month, index) =>
					payment(`${month}-10`, amounts[index], {
						bankAccountId,
						merchantKey: `EXPENSE:example current bill ${alternateNames ? index % 2 : 0}`,
						recurringPayeeKey,
					}),
				);
				const rows = [...previous, ...current];
				const snapshot = structuredClone(rows);
				const [baseline] = detectRecurringSeries(current, '2026-11-10');
				expect(baseline).toMatchObject({
					cadence: 'MONTHLY',
					amountKind,
					typicalAmount,
					monthlyEquivalent,
					nextExpectedDate: '2026-11-10',
					status: 'ACTIVE',
				});
				const originalKey = detectRecurringSeries(previous, TODAY)[0].key;
				const input = order === 'reverse' ? [...rows].reverse() : rows;
				const on = (asOf: string) => detectRecurringSeries(input, asOf);
				expect(on('2026-11-10')).toEqual([
					expect.objectContaining({
						key: originalKey,
						cadence: baseline.cadence,
						amountKind: baseline.amountKind,
						typicalAmount: baseline.typicalAmount,
						latestAmount: baseline.latestAmount,
						monthlyEquivalent: baseline.monthlyEquivalent,
						transactionIds: rows.map(({id}) => id),
						firstDate: previous[0].date,
						lastDate: current[current.length - 1].date,
						nextExpectedDate: baseline.nextExpectedDate,
						status: baseline.status,
					}),
				]);
				for (const asOf of ['2026-11-11', '2026-11-15']) {
					expect(on(asOf)[0]).toMatchObject({status: 'ACTIVE', flags: expect.arrayContaining(['LATE'])});
				}
				expect(on('2026-11-16')[0]).toMatchObject({status: 'ENDED', flags: []});
				expect(detectRecurringSeries([...rows].reverse(), '2026-11-10')).toEqual(on('2026-11-10'));
				const next = {...current[0], id: 'example-next-payment', date: baseline.nextExpectedDate};
				expect(detectRecurringSeries([...input, next], '2026-11-11')[0].restartTransactionIds).toEqual(
					on('2026-11-10')[0].restartTransactionIds,
				);
				expect(rows).toEqual(snapshot);
				expect(
					detectRecurringSeries(
						input.map((row) => (row.id === previous[0].id ? {...row, baseAmountCents: null} : row)),
						TODAY,
					)[0],
				).toMatchObject({
					typicalAmount,
					monthlyEquivalent: null,
				});
			},
		);
	});

	it.each(['forward', 'reverse'] as const)(
		'recurring continuity: preserves a qualifying current raw-name history across recognized price parts (%s)',
		(order) => {
			const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-recognized-prices';
			const previous = monthly(3, ['2036-01', '2036-02', '2036-03', '2036-04', '2036-05', '2036-06'], '20.00', {
				merchantKey: 'EXPENSE:example legacy prices',
				recurringPayeeKey,
			});
			const current = [
				'2036-07-24',
				'2036-08-24',
				'2036-09-24',
				'2036-10-24',
				'2036-11-24',
				'2036-12-19',
				'2037-01-17',
				'2037-02-15',
				'2037-03-13',
			].map((date, index) =>
				payment(date, index < 5 ? '70.00' : '21.00', {
					merchantKey: 'EXPENSE:example current prices',
					recurringPayeeKey,
				}),
			);
			const noise = ['2036-02-20', '2036-08-24'].map((date) =>
				payment(date, '0.10', {merchantKey: current[0].merchantKey, recurringPayeeKey}),
			);
			const recognized = [...previous, ...current];
			const rows = [...recognized, ...noise];
			const snapshot = structuredClone(rows);
			const input = order === 'reverse' ? [...rows].reverse() : rows;
			const asOf = '2037-04-24';
			const [baseline] = detectRecurringSeries(
				current.map((row) => ({...row, recurringPayeeKey: undefined})),
				asOf,
			);
			expect(baseline).toMatchObject({
				amountKind: 'FIXED',
				typicalAmount: '21.00',
				monthlyEquivalent: 2100n,
				nextExpectedDate: '2037-04-24',
				transactionIds: current.map(({id}) => id),
			});
			expect(
				detectRecurringSeries(
					rows.map((row) => ({...row, merchantKey: recurringPayeeKey, recurringPayeeKey: undefined})),
					asOf,
				).map(({transactionIds}) => transactionIds),
			).toEqual([[...previous, ...current.slice(5)].map(({id}) => id), current.slice(0, 5).map(({id}) => id)]);
			const [linked, ...rest] = detectRecurringSeries(input, asOf);
			expect(rest).toEqual([]);
			expect(linked).toMatchObject({
				amountKind: baseline.amountKind,
				typicalAmount: baseline.typicalAmount,
				latestAmount: baseline.latestAmount,
				monthlyEquivalent: baseline.monthlyEquivalent,
				nextExpectedDate: baseline.nextExpectedDate,
				status: baseline.status,
				transactionIds: recognized.map(({id}) => id),
			});
			const next = {
				...current[current.length - 1],
				id: 'example-recognized-next',
				date: baseline.nextExpectedDate,
			};
			expect(detectRecurringSeries([...input, next], next.date)[0].restartTransactionIds).toEqual(
				linked.restartTransactionIds,
			);
			expect(rows).toEqual(snapshot);
		},
	);

	it('linked names: preserve the yearly person-transfer exclusion', () => {
		const rows = ['2023-03-10', '2024-03-10', '2025-03-10'].map((date) => ({
			...payment(date, '120.00', {merchantKey: 'EXPENSE:alex example', personTransfer: true}),
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-person',
		}));

		expect(detectRecurringSeries(rows, TODAY)).toEqual([]);
	});
});
