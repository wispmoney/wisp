import {createOwner} from '../../utils/owner';
import {LIST, MERCHANTS, SCOPED_READS, scopeTo} from '../../utils/report-utils';

const RULE = 'scope[countThrough]=commonCoveredDay';

const MALFORMED: Array<[input: string, query: string]> = [
	['an empty selection', `${RULE}&scope[bankAccountIds]=`],
	['a selection of one empty id', `${RULE}&scope[bankAccountIds][]=`],
	['accounts without a counting rule', 'scope[bankAccountIds][]=8f3f5f0e-6f0f-4a39-9d6a-2f6d1f0b7c11'],
	['an empty scope', 'scope='],
	['a list of scopes', 'scope[0][countThrough]=commonCoveredDay'],
];

describe('Refused report scopes', () => {
	it.each(SCOPED_READS.flatMap(([read, url]) => MALFORMED.map(([input, query]) => ({read, input, url, query}))))(
		'refuses $input for the $read',
		async ({url, query}) => {
			const {agent} = await createOwner();

			const {body} = await agent.get(`${url}&${query}`).expect(400);

			expect(body).toMatchObject({code: 'invalid_request'});
		},
	);

	it.each([LIST, MERCHANTS])('needs the date with a scoped list, %s', async (path) => {
		const {agent} = await createOwner();

		const {body} = await agent.get(path).query(scopeTo()).expect(400);

		expect(body).toMatchObject({code: 'invalid_request', fields: [{field: 'asOf'}]});
	});
});
