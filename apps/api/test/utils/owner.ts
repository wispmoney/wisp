import type {SignUpRequest, TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';
import {randomBytes, randomUUID} from 'node:crypto';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';

import {getApp, webOrigin} from '../setup/e2e.setup';
import {EmailUtils, MAILPIT_API_URL} from './email-utils';
import {JobRef, runJob} from './job-utils';

export type TestOwner = {id: string; credentials: SignUpRequest; agent: TestAgent};

type OwnerOptions = {
	signup?: Pick<SignUpRequest, 'timeZone' | 'ref' | 'referrer'>;
	bankData?: TestBankDataRequest[];
	jobs?: JobRef[];
};

export function uniqueEmail(): string {
	return `user-${randomUUID()}@example.test`;
}

export function uniquePassword(): string {
	return randomBytes(9).toString('base64url');
}

export function uniqueName(): string {
	return `Example User ${randomUUID().slice(0, 8)}`;
}

export function createAccountCredentials(): SignUpRequest {
	return {
		email: uniqueEmail(),
		password: uniquePassword(),
	};
}

export async function createOwner({signup, bankData = [], jobs = []}: OwnerOptions = {}): Promise<
	TestOwner & {bankData: TestBankDataResponse[]}
> {
	const owner = await signUpOwner(signup);
	const stored: TestBankDataResponse[] = [];
	for (const data of bankData) stored.push(await storeBankData(owner.agent, data));
	for (const job of jobs) await runJob(job);
	return {...owner, bankData: stored};
}

export async function storeBankData(agent: TestAgent, data: TestBankDataRequest): Promise<TestBankDataResponse> {
	return (await agent.post('/test-data/bank-connections').send(data).expect(201)).body as TestBankDataResponse;
}

async function signUpOwner(signup: OwnerOptions['signup']): Promise<TestOwner> {
	const credentials = {...createAccountCredentials(), ...signup};
	const agent = request.agent(getApp().getHttpServer()).set('Origin', webOrigin());
	await agent.post('/auth/signup').send(credentials).expect(204);
	const code = await EmailUtils.getVerificationCode(credentials.email, MAILPIT_API_URL);
	const verified = await agent
		.post('/auth/signup/verify')
		.send({email: credentials.email, password: credentials.password, code})
		.expect(200);
	return {id: verified.body.id, credentials, agent};
}
