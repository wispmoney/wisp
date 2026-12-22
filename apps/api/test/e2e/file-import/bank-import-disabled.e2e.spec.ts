import {createOwner} from '../../utils/owner';

describe('Bank imports while FILE_IMPORT_ENABLED is off', () => {
	it.each([
		['post', '/bank-imports'],
		['get', '/bank-imports'],
		['delete', '/bank-imports/00000000-0000-4000-8000-000000000000'],
	] as const)('%s %s answers 404', async (method, path) => {
		const {agent} = await createOwner();

		await agent[method](path).expect(404);
	});
});
