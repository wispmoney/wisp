import {INVALID_REQUEST_CODE, INVALID_REQUEST_MESSAGE, type InvalidField} from '@wisp/contracts';
import {randomBytes, randomUUID} from 'node:crypto';
import {Server as HttpServer} from 'node:http';
import {Server} from 'node:net';
import request, {Response} from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {SessionService} from '@core/session/session.service';
import {SignUpDto} from '@modules/auth/api/dtos/signup.dto';
import {SIGN_UP_IP_KEY_PREFIX} from '@modules/auth/sign-up/sign-up-limits.service';

import {getApp, webOrigin} from '../setup/e2e.setup';
import {EmailUtils} from './email-utils';

export function uniqueEmail(): string {
	return `user-${randomUUID()}@example.test`;
}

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

export async function clearSignUpCounts(): Promise<void> {
	const app = getApp();
	const redis = app.get(REDIS);
	const keys = await redis.keys(`${SIGN_UP_IP_KEY_PREFIX}*`);
	if (keys.length > 0) await redis.del(...keys);
	await app.get(DataSource).query('DELETE FROM sign_up_days');
}

export function expectValidationMessage(response: Response, pattern: RegExp): void {
	expect(response.body).toEqual({
		statusCode: 400,
		code: INVALID_REQUEST_CODE,
		message: INVALID_REQUEST_MESSAGE,
		fields: expect.any(Array),
	});
	expect(response.body.fields.map(({field, rule}: InvalidField) => `${field}: ${rule}`)).toEqual(
		expect.arrayContaining([expect.stringMatching(pattern)]),
	);
}

export function expectInvalidField(response: Response, field: string): void {
	expect(response.body).toEqual({
		statusCode: 400,
		code: INVALID_REQUEST_CODE,
		message: INVALID_REQUEST_MESSAGE,
		fields: expect.arrayContaining([{field, rule: expect.any(String)}]),
	});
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

export async function startLoginPausedAfterPasswordCheck(
	httpServer: Server,
	credentials: Pick<SignUpDto, 'email' | 'password'>,
): Promise<{agent: TestAgent; finish: () => Promise<number>}> {
	if (!httpServer.listening) await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
	const sessions = getApp().get(SessionService);
	const initialize = sessions.initializeSessionMetadata.bind(sessions);
	let paused!: () => void;
	const reachedSession = new Promise<void>((resolve) => (paused = resolve));
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	jest.spyOn(sessions, 'initializeSessionMetadata').mockImplementationOnce(async (req) => {
		paused();
		await released;
		return initialize(req);
	});

	const agent = request.agent(httpServer).set('Origin', webOrigin());
	const done = agent
		.post('/auth/login')
		.send({email: credentials.email, password: credentials.password})
		.then((res) => res.status);
	await reachedSession;
	return {
		agent,
		finish: () => {
			release();
			return done;
		},
	};
}

export async function stopListening(httpServer: Server): Promise<void> {
	if (!httpServer.listening) return;
	// Node.js: `server.close` waits for open connections.
	(httpServer as HttpServer).closeAllConnections();
	await new Promise<void>((resolve, reject) => httpServer.close((error) => (error ? reject(error) : resolve())));
}
