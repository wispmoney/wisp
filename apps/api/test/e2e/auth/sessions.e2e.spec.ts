import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import Redis from 'ioredis';
import {Server} from 'net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {REDIS} from '@core/redis/redis.constants';
import {ALL_OTHER_SESSIONS_REVOKED, SESSION_REVOKE_SUCCESS} from '@core/session/api-messages.constants';
import {SessionResponseDto} from '@core/session/session-response.dto';
import {LAST_SEEN_UPDATE_INTERVAL_MS, SessionService} from '@core/session/session.service';
import {Account} from '@modules/account/account.entity';

import {
	SESSION_TEST_ACCOUNT_EMAIL,
	SESSION_TEST_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {getApp, loginAgent} from '../../setup/e2e.setup';
import {createVerifiedAccount, expectValidationMessage} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

describe('AuthController - Sessions', () => {
	let httpServer: Server;
	let redis: Redis;
	let sessionPrefix: string;

	beforeAll(async () => {
		httpServer = getApp().getHttpServer();
		redis = getApp().get<Redis>(REDIS);
		sessionPrefix = `${getApp().get(ConfigurationService).get('SESSION_REDIS_KEY')}:`;
	});

	const readCurrentSessionId = async (agent: TestAgent) => {
		const sessions: SessionResponseDto[] = (await agent.get('/auth/sessions').expect(200)).body;
		return sessions.find((s) => s.isCurrent)!.id;
	};

	const readLastSeenAt = async (sessionId: string) =>
		JSON.parse((await redis.get(sessionPrefix + sessionId))!).metadata.lastSeenAt as string;

	const storeLastSeenAt = async (sessionId: string, lastSeenAt: string, ttlSeconds = 60) => {
		const key = sessionPrefix + sessionId;
		const data = JSON.parse((await redis.get(key))!);
		data.metadata.lastSeenAt = lastSeenAt;
		await redis.set(key, JSON.stringify(data), 'EX', ttlSeconds);
	};

	const staleLastSeenAt = () => new Date(Date.now() - LAST_SEEN_UPDATE_INTERVAL_MS - 60_000).toISOString();

	describe('GET /auth/sessions', () => {
		let verifiedAgent1: TestAgent;
		let verifiedAgent2: TestAgent;

		beforeEach(async () => {
			verifiedAgent1 = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

			verifiedAgent2 = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
		});

		it('should return all active sessions, marking the current one', async () => {
			const response = await verifiedAgent1.get('/auth/sessions').expect(200);

			const sessions: SessionResponseDto[] = response.body;
			expect(Array.isArray(sessions)).toBe(true);
			expect(sessions.length).toBeGreaterThanOrEqual(2);

			const currentSessions = sessions.filter((s) => s.isCurrent === true);
			expect(currentSessions).toHaveLength(1);
			const currentSession = currentSessions[0];
			expect(currentSession).toBeDefined();
			expect(currentSession.isCurrent).toBe(true);

			const nonCurrentSessions = sessions.filter((s) => s.isCurrent === false);
			expect(nonCurrentSessions.length).toBeGreaterThanOrEqual(1);
			nonCurrentSessions.forEach((session) => {
				expect(session.isCurrent).toBe(false);
			});

			const expectedSessionStructure = {
				id: expect.any(String),
				ip: expect.any(String),
				deviceType: expect.any(String),
				browserType: expect.any(String),
				name: expect.any(String),
				location: expect.any(String),
				createdAt: expect.any(String),
				lastSeenAt: expect.any(String),
				isCurrent: expect.any(Boolean),
			};

			sessions.forEach((session) => {
				expect(session).toEqual(expect.objectContaining(expectedSessionStructure));
				expect(session.id.length).toBeGreaterThan(0);
				expect(Date.parse(session.createdAt)).not.toBeNaN();
				expect(Date.parse(session.lastSeenAt)).not.toBeNaN();
			});

			const response2 = await verifiedAgent2.get('/auth/sessions').expect(200);
			const sessions2: SessionResponseDto[] = response2.body;
			expect(sessions2.length).toBeGreaterThanOrEqual(2);
			const currentSessions2 = sessions2.filter((s) => s.isCurrent === true);
			expect(currentSessions2).toHaveLength(1);
			expect(currentSessions2[0].id).not.toEqual(currentSession.id);
		});
	});

	describe('authenticated requests', () => {
		it('keeps a session saved without a generation signed in until its account ends its sessions', async () => {
			const {credentials, agent: caller} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
			const agent = await loginAgent(httpServer, credentials.email, credentials.password);
			const sessionId = await readCurrentSessionId(agent);
			const key = sessionPrefix + sessionId;
			const {generation: _generation, ...savedBeforeGenerations} = JSON.parse((await redis.get(key))!);
			await redis.set(key, JSON.stringify(savedBeforeGenerations), 'KEEPTTL');

			await agent.get('/accounts/me').expect(200);
			await caller.delete('/auth/sessions').expect(200);
			await redis.set(key, JSON.stringify(savedBeforeGenerations), 'EX', 60);
			await agent.get('/accounts/me').expect(401);
			expect(await redis.exists(key)).toBe(0);
		});

		it('refuses a session whose account is gone', async () => {
			const {agent, credentials} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
			await getApp().get(DataSource).getRepository(Account).delete({email: credentials.email});

			const refused = await agent.get('/accounts/me').expect(401);

			expect(refused.body).toEqual({
				statusCode: 401,
				code: 'session_expired',
				message: AUTH_ERROR_MESSAGES.session_expired,
			});
		});

		it('records when a session was last seen at most once per update interval', async () => {
			const cookieName = getApp().get(ConfigurationService).get('SESSION_COOKIE_NAME');
			const agent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
			const sessionId = await readCurrentSessionId(agent);
			const recent = await readLastSeenAt(sessionId);

			await storeLastSeenAt(sessionId, recent);
			const recentResponse = await agent.get('/accounts/me').expect(200);
			expect(await readLastSeenAt(sessionId)).toBe(recent);
			expect(await redis.ttl(sessionPrefix + sessionId)).toBeLessThanOrEqual(60);
			expect(recentResponse.headers['set-cookie']).toBeUndefined();

			const stale = staleLastSeenAt();
			await storeLastSeenAt(sessionId, stale);
			const before = Date.now();
			const staleResponse = await agent.get('/accounts/me').expect(200);
			expect(Date.parse(await readLastSeenAt(sessionId))).toBeGreaterThanOrEqual(before - 1000);
			expect(await redis.ttl(sessionPrefix + sessionId)).toBeGreaterThan(60);
			expect(staleResponse.headers['set-cookie']).toEqual([
				expect.stringMatching(new RegExp(`^${cookieName}=.*; Expires=`)),
			]);
		});
	});

	describe('DELETE /auth/sessions', () => {
		let verifiedAgent1: TestAgent;
		let verifiedAgent2: TestAgent;
		let verifiedAgent3: TestAgent;
		let currentSessionIdAgent1: string | null = null;

		beforeEach(async () => {
			verifiedAgent1 = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

			verifiedAgent2 = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

			verifiedAgent3 = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

			const response = await verifiedAgent1.get('/auth/sessions').expect(200);
			const sessions: SessionResponseDto[] = response.body;
			const currentSession = sessions.find((s) => s.isCurrent);
			expect(currentSession).toBeDefined();
			currentSessionIdAgent1 = currentSession!.id;
		});

		it('revokes other sessions of the authenticated account and keeps its personal access tokens working', async () => {
			const {body: pat} = await verifiedAgent1
				.post('/personal-access-tokens')
				.set('Origin', 'http://localhost:5173')
				.send({name: 'Example client', password: VERIFIED_ACCOUNT_PASSWORD})
				.expect(201);
			await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(200);
			const initialResponse = await verifiedAgent1.get('/auth/sessions').expect(200);
			const initialSessions: SessionResponseDto[] = initialResponse.body;
			expect(initialSessions.length).toBeGreaterThanOrEqual(3);

			await verifiedAgent1
				.delete('/auth/sessions')
				.expect(200)
				.expect((res) => {
					expect(res.body.message).toBe(ALL_OTHER_SESSIONS_REVOKED);
				});

			const finalResponse = await verifiedAgent1.get('/auth/sessions').expect(200);
			const finalSessions: SessionResponseDto[] = finalResponse.body;
			expect(finalSessions).toHaveLength(1);
			expect(finalSessions[0].isCurrent).toBe(true);
			expect(finalSessions[0].id).toEqual(currentSessionIdAgent1);

			await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(200);
			await verifiedAgent2.get('/accounts/me').expect(401);
			await verifiedAgent3.get('/accounts/me').expect(401);

			const callerKey = sessionPrefix + currentSessionIdAgent1;
			const {generation: _generation, ...loadedBefore} = JSON.parse((await redis.get(callerKey))!);
			await redis.set(callerKey, JSON.stringify(loadedBefore), 'KEEPTTL');
			await verifiedAgent1.get('/accounts/me').expect(200);
			await verifiedAgent1.get('/accounts/me').expect(200);
		});

		it('should return success message and not change session count when only the current session exists', async () => {
			const agent = await loginAgent(httpServer, SESSION_TEST_ACCOUNT_EMAIL, SESSION_TEST_ACCOUNT_PASSWORD);

			const initialResponse = await agent.get('/auth/sessions').expect(200);
			expect(initialResponse.body).toHaveLength(1);
			expect(initialResponse.body[0].isCurrent).toBe(true);
			const currentId = initialResponse.body[0].id;

			await agent
				.delete('/auth/sessions')
				.expect(200)
				.expect((res) => {
					expect(res.body.message).toBe(ALL_OTHER_SESSIONS_REVOKED);
				});

			const finalResponse = await agent.get('/auth/sessions').expect(200);
			expect(finalResponse.body).toHaveLength(1);
			expect(finalResponse.body[0].id).toEqual(currentId);
		});
	});

	describe('DELETE /auth/sessions/:sessionId', () => {
		let verifiedAgent1: TestAgent;
		let sessionToRevokeId: string | null = null;
		let currentSessionId: string | null = null;

		beforeEach(async () => {
			verifiedAgent1 = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

			await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

			const response = await verifiedAgent1.get('/auth/sessions').expect(200);
			const sessions: SessionResponseDto[] = response.body;

			const currentSession = sessions.find((s) => s.isCurrent);
			const nonCurrentSession = sessions.find((s) => !s.isCurrent);

			expect(currentSession).toBeDefined();
			expect(nonCurrentSession).toBeDefined();

			currentSessionId = currentSession!.id;
			sessionToRevokeId = nonCurrentSession!.id;
		});

		it('revokes another session for the authenticated account and keeps its personal access tokens', async () => {
			expect(sessionToRevokeId).toBeDefined();
			const {body: pat} = await verifiedAgent1
				.post('/personal-access-tokens')
				.set('Origin', 'http://localhost:5173')
				.send({name: 'Example single-session client', password: VERIFIED_ACCOUNT_PASSWORD})
				.expect(201);

			await verifiedAgent1
				.delete(`/auth/sessions/${sessionToRevokeId}`)
				.expect(200)
				.expect((res) => {
					expect(res.body.message).toEqual(SESSION_REVOKE_SUCCESS);
				});

			const responseAfter = await verifiedAgent1.get('/auth/sessions').expect(200);
			const sessionsAfter: SessionResponseDto[] = responseAfter.body;
			const revokedSession = sessionsAfter.find((s) => s.id === sessionToRevokeId);
			expect(revokedSession).toBeUndefined();
			expect(sessionsAfter.some((s) => s.id === currentSessionId)).toBe(true);
			await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(200);
		});

		it('should keep a session revoked when one of its requests was in flight', async () => {
			const victim = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
			const victimId = await readCurrentSessionId(victim);
			await storeLastSeenAt(victimId, staleLastSeenAt(), 600);

			const sessionService = getApp().get(SessionService);
			const getSessions = sessionService.getSessions.bind(sessionService);
			let release!: () => void;
			const released = new Promise<void>((resolve) => (release = resolve));
			let entered!: () => void;
			const inHandler = new Promise<void>((resolve) => (entered = resolve));
			const spy = jest.spyOn(sessionService, 'getSessions').mockImplementationOnce(async (...args) => {
				entered();
				await released;
				return getSessions(...args);
			});

			try {
				const inFlight = victim.get('/auth/sessions').then((response) => response);
				await inHandler;
				await verifiedAgent1.delete(`/auth/sessions/${victimId}`).expect(200);
				release();
				await inFlight;
			} finally {
				release();
				spy.mockRestore();
			}

			await victim.get('/accounts/me').expect(401);
		});

		it('should fail with 409 Conflict when trying to revoke the current session', async () => {
			expect(currentSessionId).toBeDefined();

			await verifiedAgent1
				.delete(`/auth/sessions/${currentSessionId}`)
				.expect(409)
				.expect((res) => {
					expect(res.body).toEqual({
						statusCode: 409,
						code: 'current_session',
						message: AUTH_ERROR_MESSAGES.current_session,
					});
				});
		});

		it('should fail with 404 Not Found for a non-existent session ID', async () => {
			const nonExistentId = '00000000000000000000000000000000';

			await verifiedAgent1
				.delete(`/auth/sessions/${nonExistentId}`)
				.expect(404)
				.expect((res) => {
					expect(res.body).toEqual({
						statusCode: 404,
						code: 'session_not_found',
						message: AUTH_ERROR_MESSAGES.session_not_found,
					});
				});
		});

		it.each([
			['too short', 'invalid-id', /sessionId: Must contain 32 to 32 characters/],
			['too long', 'a'.repeat(33), /sessionId: Must contain 32 to 32 characters/],
		])(
			'should fail with 400 Bad Request for an invalid session ID format (%s)',
			async (_case, sessionId, message) => {
				const response = await verifiedAgent1.delete(`/auth/sessions/${sessionId}`).expect(400);
				expectValidationMessage(response, message);
			},
		);
	});
});
