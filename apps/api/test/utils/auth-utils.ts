import {
	INVALID_REQUEST_CODE,
	INVALID_REQUEST_MESSAGE,
	type InvalidField,
	PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES,
	type SignUpRequest,
} from '@wisp/contracts';
import {Server as HttpServer} from 'node:http';
import {Server} from 'node:net';
import request, {Response} from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {SessionService} from '@core/session/session.service';

import {getApp, webOrigin} from '../setup/e2e.setup';
import {listenOnLoopback} from './http-server';
import {TestOwner, createOwner} from './owner';

export {createAccountCredentials, uniqueEmail, uniqueName, uniquePassword} from './owner';

export const ACCESS_TOKEN_REFUSED_BODY = {
	statusCode: 401,
	code: 'access_token_refused',
	message: PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES.access_token_refused,
};

export async function clearSignUpCounts(): Promise<void> {
	await getApp().get(DataSource).query('DELETE FROM sign_up_days');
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

export function invalidRequest(field: string, rule: unknown) {
	return {
		statusCode: 400,
		code: INVALID_REQUEST_CODE,
		message: INVALID_REQUEST_MESSAGE,
		fields: [{field, rule}],
	};
}

export function expectInvalidField(response: Response, field: string): void {
	expect(response.body).toEqual({
		statusCode: 400,
		code: INVALID_REQUEST_CODE,
		message: INVALID_REQUEST_MESSAGE,
		fields: expect.arrayContaining([{field, rule: expect.any(String)}]),
	});
}

export function createVerifiedAccount(
	_httpServer: Server,
	_mailpitApiUrl: string,
	signup: Pick<SignUpRequest, 'timeZone' | 'ref' | 'referrer'> = {},
): Promise<TestOwner> {
	return createOwner({signup});
}

export async function startLoginPausedAfterPasswordCheck(
	httpServer: Server,
	credentials: Pick<SignUpRequest, 'email' | 'password'>,
): Promise<{agent: TestAgent; finish: () => Promise<number>}> {
	await listenOnLoopback();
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
