import {randomBytes, randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request, {Response} from 'supertest';
import TestAgent from 'supertest/lib/agent';

import {SignUpDto} from '@modules/auth/api/dtos/signup.dto';

import {webOrigin} from '../setup/e2e.setup';
import {EmailUtils} from './email-utils';

export function uniqueEmail(): string {
	return `user-${randomUUID()}@example.test`;
}

/** A random 12-character password, within the 8–255 character limit. */
export function uniquePassword(): string {
	return randomBytes(9).toString('base64url');
}

export function uniqueName(): string {
	return `Example User ${randomUUID().slice(0, 8)}`;
}

export function createAccountCredentials(): SignUpDto {
	return {
		email: uniqueEmail(),
		password: uniquePassword(),
	};
}

export function expectValidationMessage(response: Response, pattern: RegExp): void {
	expect(response.body.message).toEqual(expect.arrayContaining([expect.stringMatching(pattern)]));
}

export async function createVerifiedAccount(
	httpServer: Server,
	mailpitApiUrl: string,
	signup: Pick<SignUpDto, 'timeZone' | 'ref' | 'referrer'> = {},
): Promise<{id: string; credentials: SignUpDto; agent: TestAgent}> {
	const credentials = {...createAccountCredentials(), ...signup};
	await request(httpServer).post('/auth/signup').set('Origin', webOrigin()).send(credentials).expect(202);
	const code = await EmailUtils.getVerificationCode(credentials.email, mailpitApiUrl);
	const agent = request.agent(httpServer).set('Origin', webOrigin());
	const verified = await agent
		.post('/auth/signup/verify')
		.send({email: credentials.email, password: credentials.password, code})
		.expect(200);
	return {id: verified.body.id, credentials, agent};
}
