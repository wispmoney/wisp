import {type MerchantGroup, type MerchantGroupsResponse} from '@wisp/contracts';

import {bankRow, named} from '../../utils/bank-rows';
import {createOwner} from '../../utils/owner';

describe('A merchant’s main category', () => {
	it('names the category most of a merchant’s spending is in, or most of the money received without any', async () => {
		const {agent} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: [
								...(
									[
										['Example Several', '-20.00', 'GROCERIES'],
										['Example Several', '-15.00', 'EATING_OUT'],
										['Example Several', '-15.00', 'EATING_OUT'],
										['Example Several', '-90.00', null],
										['Example Returns', '-60.00', 'SHOPPING'],
										['Example Returns', '55.00', 'REFUND'],
										['Example Returns', '-4.00', 'SERVICES'],
										['Example Employer', '2500.00', 'INCOME'],
										['Example Employer', '-5.00', null],
										['Example Unknown', '-7.00', null],
									] as const
								).map(([name, amount, category], index) =>
									bankRow(`2026-10-${10 + index}`, amount, {...named(name), category}),
								),
							],
						},
						{
							hidden: true,
							transactions: [
								bankRow('2026-10-02', '-500.00', {...named('Example Several'), category: 'TRAVEL'}),
							],
						},
					],
				},
			],
		});
		const mainCategories = async (query = {}) => {
			const {body} = await agent.get('/merchants').query(query).expect(200);
			const {merchants} = body as MerchantGroupsResponse;
			return Object.fromEntries(merchants.map(({name, mainCategory}) => [name, mainCategory]));
		};
		const allTime = {
			'Example Several': 'EATING_OUT',
			'Example Returns': 'SHOPPING',
			'Example Employer': 'INCOME',
			'Example Unknown': null,
		};
		expect(await mainCategories()).toEqual(allTime);
		expect(await mainCategories({search: 'several', to: '2026-10-11'})).toEqual({'Example Several': 'GROCERIES'});
		const {body} = await agent.get('/merchants').expect(200);
		for (const {id, name, mainCategory} of (body as MerchantGroupsResponse).merchants) {
			const {body: merchant} = await agent.get(`/merchants/${id}`).expect(200);
			expect({name, mainCategory: (merchant as MerchantGroup).mainCategory}).toEqual({name, mainCategory});
		}
	});
});
