import {getApp} from '../../setup/e2e.setup';
import {registeredRoutes} from '../../utils/registered-routes';

describe('Limits of the registered routes', () => {
	it('gives every upload, and every change that needs no session, a limit of its own', () => {
		const guarded = registeredRoutes(getApp()).filter(
			({method, needsSession, takesFiles}) => takesFiles || (!needsSession && method !== 'get'),
		);
		const unlimited = guarded
			.filter(({hasOwnLimit}) => !hasOwnLimit)
			.map(({method, path}) => `${method} ${path} needs its own @Throttle: apps/api/docs/request-limits.md`);

		expect(guarded.map(({method, path}) => `${method} ${path}`)).toEqual(
			expect.arrayContaining(['post /auth/login', 'post /mcp', 'post /bank-imports']),
		);
		expect(unlimited).toEqual([]);
	});
});
