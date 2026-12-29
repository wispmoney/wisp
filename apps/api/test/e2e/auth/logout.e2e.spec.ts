import {Server} from 'node:net';
import request from 'supertest';

import {VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD} from '../../../scripts/seed-data/seed.constants';
import {getApp, getSessionCookie, loginAgent, withRequestLimitsE2e} from '../../setup/e2e.setup';

describe('AuthController - Logout', () => {
	let httpServer: Server;

	beforeAll(async () => {
		httpServer = getApp().getHttpServer();
	});

	describe('POST /auth/logout', () => {
		it('logs out an authenticated account and keeps its personal access tokens', async () => {
			const agent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
			await agent.get('/accounts/me').expect(200);
			const {body: pat} = await agent
				.post('/personal-access-tokens')
				.set('Origin', 'http://localhost:5173')
				.send({name: 'Example logout client', password: VERIFIED_ACCOUNT_PASSWORD})
				.expect(201);

			const response = await agent.post('/auth/logout').send().expect(204);

			const sessionCookie = getSessionCookie(response);
			expect(sessionCookie).toMatch(/Max-Age=0|Expires=.*1970/);
			expect(sessionCookie).toMatch(/Path=\//);

			await agent.get('/accounts/me').expect(401);
			await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(200);
		});

		it('works for each of many devices in one minute', () =>
			withRequestLimitsE2e(async () => {
				for (let device = 0; device < 8; device++) {
					const agent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
					await agent.post('/auth/logout').send().expect(204);
				}
			}));
	});
});
