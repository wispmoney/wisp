import type {Account as AccountResponse, DemoStartRequest} from '@wisp/contracts';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';
import {ACCOUNT_CLEANUP_QUEUE, DELETE_UNUSED_DEMOS_JOB} from '@modules/account/account-cleanup-queue.constants';
import {Account} from '@modules/account/account.entity';
import {IS_DEMO} from '@modules/account/demo-account';

import {getApp, webOrigin} from '../setup/e2e.setup';
import type {JobRef} from './job-utils';

export const DELETE_UNUSED_DEMOS: JobRef = {queue: ACCOUNT_CLEANUP_QUEUE, job: DELETE_UNUSED_DEMOS_JOB};

async function setDemo(settings: Partial<OperatorSettings>): Promise<void> {
	await getApp().get(DataSource).getRepository(OperatorSettings).update({id: 1}, settings);
}

export async function openDemo(demoLimit = 2000): Promise<void> {
	await setDemo({demoOpen: true, demoLimit, demoLastFullAt: null});
}

export async function closeDemo(): Promise<void> {
	await setDemo({demoOpen: false});
}

export function visitor(): TestAgent {
	return request.agent(getApp().getHttpServer()).set('Origin', webOrigin());
}

export async function startDemo(body: DemoStartRequest = {}): Promise<{agent: TestAgent; id: string}> {
	const agent = visitor();
	await agent.post('/demo').send(body).expect(200, {outcome: 'started'});
	const {id} = (await agent.get('/accounts/me').expect(200)).body as AccountResponse;
	return {agent, id};
}

export function demoIds(): Promise<string[]> {
	return getApp()
		.get(DataSource)
		.getRepository(Account)
		.find({select: {id: true}, where: IS_DEMO})
		.then((demos) => demos.map(({id}) => id));
}

export async function removeDemos(): Promise<void> {
	await getApp().get(DataSource).getRepository(Account).delete(IS_DEMO);
}
