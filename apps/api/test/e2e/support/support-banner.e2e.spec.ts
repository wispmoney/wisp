import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';

import {getApp} from '../../setup/e2e.setup';

describe('Support banner', () => {
	let httpServer: Server;
	let dataSource: DataSource;

	beforeAll(() => {
		httpServer = getApp().getHttpServer();
		dataSource = getApp().get(DataSource);
	});

	it('answers without a login with no banner until the operator sets a text, then with that text', async () => {
		await request(httpServer).get('/support-banner').expect(200, {text: null});

		const text = 'Imports are slow today. Your data is safe.';
		await dataSource.getRepository(OperatorSettings).save({id: 1, supportBanner: text});
		await request(httpServer).get('/support-banner').expect(200, {text});

		await dataSource.getRepository(OperatorSettings).save({id: 1, supportBanner: ''});
		await request(httpServer).get('/support-banner').expect(200, {text: null});
	});
});
