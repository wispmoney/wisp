import {INestApplication} from '@nestjs/common';
import {Server} from 'node:net';
import request from 'supertest';

import {getApp, webOrigin} from '../../setup/e2e.setup';

describe('Health page (e2e)', () => {
	let app: INestApplication<Server>;

	beforeAll(() => {
		app = getApp();
	});

	it('reports the API, the database and Redis up without a login', async () => {
		const response = await request(app.getHttpServer()).get('/health').expect(200);

		expect(response.body).toMatchObject({
			status: 'ok',
			info: {api: {status: 'up'}, database: {status: 'up'}, redis: {status: 'up'}},
		});
		expect(response.headers['x-content-type-options']).toBe('nosniff');
		expect(response.headers['x-powered-by']).toBeUndefined();
	});

	it('answers a preflight request from the web app with the security headers', async () => {
		const response = await request(app.getHttpServer())
			.options('/health')
			.set('Origin', webOrigin())
			.set('Access-Control-Request-Method', 'GET')
			.expect(204);

		expect(response.headers['access-control-allow-origin']).toBe(webOrigin());
		expect(response.headers['x-content-type-options']).toBe('nosniff');
	});
});
