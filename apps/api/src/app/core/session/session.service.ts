import {Inject, Injectable} from '@nestjs/common';
import {Request} from 'express';
import {Session} from 'express-session';
import * as geoip from 'fast-geoip';
import Redis from 'ioredis';
import ms from 'ms';
import {IResult, UAParser} from 'ua-parser-js';

import {ConfigurationService} from '@core/config/config.service';
import {authError} from '@core/errors/wisp.error';
import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';
import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';

import {AuthenticatedSession} from './authenticated-session.interface';
import {PRIVATE_NETWORK, isNonPublicIp} from './non-public-ip';
import {SessionResponseDto, UNKNOWN} from './session-response.dto';

export const LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

type StoredSession = Session & AuthenticatedSession;

// apps/api/docs/auth-and-sessions.md, "Bearer tokens and sessions": the generation key sits outside the namespace session scans match.
export function sessionGenerationKey(prefix: string, accountId: Account['id']) {
	return `${prefix}-generation:${accountId}`;
}

// apps/api/docs/auth-and-sessions.md, "Bearer tokens and sessions": the generation key lives twice the session lifetime, and an ending moves it to at least now.
const ADVANCE_GENERATION_SCRIPT = `
local current = tonumber(redis.call('HGET', KEYS[1], 'generation') or '0')
local generation = math.max(current + 1, tonumber(ARGV[1]))
redis.call('HSET', KEYS[1], 'generation', generation, 'keeper', ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return generation
`;

@Injectable()
export class SessionService {
	private readonly REDIS_KEY: string;
	private readonly lastSeenUpdateIntervalMs: number;
	private readonly generationLifetimeMs: number;

	constructor(
		@Inject(REDIS) private readonly redisClient: Redis,
		private readonly configService: ConfigurationService,
		private readonly tokens: PersonalAccessTokenService,
	) {
		this.REDIS_KEY = this.configService.get('SESSION_REDIS_KEY');
		const sessionLifetimeMs = ms(this.configService.get('SESSION_EXPIRATION') as ms.StringValue);
		this.lastSeenUpdateIntervalMs = Math.min(LAST_SEEN_UPDATE_INTERVAL_MS, sessionLifetimeMs / 2);
		this.generationLifetimeMs = 2 * sessionLifetimeMs;
	}

	async getSessions(accountId: Account['id'], currentSessionId: string | null) {
		return (await this._findStoredSessions(accountId)).map(
			({id, data}) => new SessionResponseDto({id, ...data.metadata, isCurrent: id === currentSessionId}),
		);
	}

	async lastSeenAt(accountId: Account['id']): Promise<Date | null> {
		const seen = (await this._findStoredSessions(accountId)).flatMap(({data}) =>
			data.metadata ? [Date.parse(data.metadata.lastSeenAt)] : [],
		);
		return seen.length > 0 ? new Date(Math.max(...seen)) : null;
	}

	async findActiveSessionIds(accountId: Account['id'], sessionIds: readonly string[]): Promise<Set<string>> {
		if (sessionIds.length === 0) return new Set();
		const values = await this.redisClient.mget(sessionIds.map((sessionId) => this._sessionKey(sessionId)));
		return new Set(
			sessionIds.filter((_sessionId, index) => {
				const value = values[index];
				return value !== null && (JSON.parse(value) as AuthenticatedSession)?.passport?.user === accountId;
			}),
		);
	}

	async revokeSession(accountId: Account['id'], currentSessionId: string, sessionIdToRevoke: string): Promise<void> {
		if (sessionIdToRevoke === currentSessionId) {
			throw authError(409, 'current_session');
		}

		const sessionKey = this._sessionKey(sessionIdToRevoke);
		const sessionDataString = await this.redisClient.get(sessionKey);
		if (!sessionDataString) {
			throw authError(404, 'session_not_found');
		}

		const sessionData = JSON.parse(sessionDataString) as AuthenticatedSession;
		if (sessionData?.passport?.user !== accountId) {
			throw authError(404, 'session_not_found');
		}

		await this.redisClient.del(sessionKey);
	}

	async revokeAllCredentials(accountId: Account['id'], currentSession: StoredSession | null): Promise<void> {
		await this.tokens.revokeAll(accountId);
		await this.endAllSessions(accountId, currentSession);
		await this._deleteEndedSessions(accountId);
	}

	async revokeAllOtherSessions(accountId: Account['id'], currentSession: StoredSession): Promise<void> {
		await this.endAllSessions(accountId, currentSession);
		await this._deleteEndedSessions(accountId);
	}

	async revokeEndedCredentials(accountId: Account['id']): Promise<void> {
		await this.tokens.revokeAll(accountId);
		await this._deleteEndedSessions(accountId);
	}

	// apps/api/docs/auth-and-sessions.md, "Bearer tokens and sessions": ending all sessions spares only the caller's session and later logins.
	async endAllSessions(accountId: Account['id'], currentSession: StoredSession | null): Promise<void> {
		await this.redisClient.eval(
			ADVANCE_GENERATION_SCRIPT,
			1,
			this._generationKey(accountId),
			Date.now(),
			currentSession?.id ?? '',
			this.generationLifetimeMs,
		);
	}

	// apps/api/docs/auth-and-sessions.md, "Bearer tokens and sessions": sign-in reads the generation before the credential check.
	async readGeneration(accountId: Account['id'] | undefined): Promise<number> {
		const key = this._generationKey(accountId ?? 'unknown');
		return Number((await this.redisClient.hget(key, 'generation')) ?? 0);
	}

	async startSession(request: Request, generation: number) {
		(request.session as AuthenticatedSession).generation = generation;
		await this.initializeSessionMetadata(request);
	}

	async endIfStale(request: Request) {
		const session: StoredSession = request.session;
		const accountId = session.passport?.user;
		if (!accountId) return;
		const {generation, keeper} = await this._readGenerationState(accountId);
		if ((session.generation ?? 0) >= generation) return;
		if (session.id === keeper) {
			session.generation = generation;
			return;
		}
		await new Promise<void>((resolve, reject) =>
			session.regenerate((error?: Error) => (error ? reject(error) : resolve())),
		);
	}

	async initializeSessionMetadata(request: Request) {
		if (!request.session) return;

		const session: AuthenticatedSession = request.session;
		if (!session.passport?.user || session.metadata) return;

		const userAgent = request.headers['user-agent'];
		const now = new Date().toISOString();

		const {name, deviceType, browserType} = this._parseUserAgent(userAgent);
		const location = await this._getLocationByIp(request.ip);

		session.metadata = {
			ip: request.ip ?? UNKNOWN,
			deviceType,
			browserType,
			name,
			createdAt: now,
			lastSeenAt: now,
			location,
		};
	}

	updateLastSeen(session: AuthenticatedSession) {
		if (!session.passport?.user || !session.metadata) return;

		const now = Date.now();
		if (now - Date.parse(session.metadata.lastSeenAt) < this.lastSeenUpdateIntervalMs) return;
		session.metadata.lastSeenAt = new Date(now).toISOString();
	}

	private async _deleteEndedSessions(accountId: Account['id']): Promise<void> {
		const {generation, keeper} = await this._readGenerationState(accountId);
		const ended = (await this._findStoredSessions(accountId)).filter(
			({id, data}) => id !== keeper && (data.generation ?? 0) < generation,
		);
		if (ended.length === 0) return;

		const pipeline = this.redisClient.pipeline();
		for (const {id} of ended) {
			pipeline.del(this._sessionKey(id));
		}
		await pipeline.exec();
	}

	private async _findStoredSessions(accountId: Account['id']) {
		const sessions: {id: string; data: AuthenticatedSession}[] = [];

		const scanBatchSize = '250';
		let cursor = '0';
		const prefix = `${this.REDIS_KEY}:`;
		const matchPattern = `${prefix}*`;

		while (true) {
			const reply = await this.redisClient.scan(cursor, 'MATCH', matchPattern, 'COUNT', scanBatchSize);

			cursor = reply[0];
			const keys = reply[1];

			if (keys.length > 0) {
				const sessionDataStrings = await this.redisClient.mget(keys);

				for (let i = 0; i < keys.length; i++) {
					const sessionDataString = sessionDataStrings[i];
					if (!sessionDataString) continue;

					const data = JSON.parse(sessionDataString) as AuthenticatedSession;
					if (data?.passport?.user !== accountId) continue;
					sessions.push({id: keys[i].substring(prefix.length), data});
				}
			}

			if (cursor === '0') break;
		}
		return sessions;
	}

	private async _readGenerationState(accountId: Account['id']) {
		const [stored, keeper] = await this.redisClient.hmget(this._generationKey(accountId), 'generation', 'keeper');
		return {generation: Number(stored ?? 0), keeper};
	}

	private _sessionKey(sessionId: string) {
		return `${this.REDIS_KEY}:${sessionId}`;
	}

	private _generationKey(accountId: Account['id']) {
		return sessionGenerationKey(this.REDIS_KEY, accountId);
	}

	private _parseUserAgent(userAgent?: string) {
		if (!userAgent) {
			return {
				name: UNKNOWN,
				deviceType: UNKNOWN,
				browserType: UNKNOWN,
			};
		}

		const parser = new UAParser(userAgent);
		const result: IResult = parser.getResult();

		const browserName = result.browser?.name;
		const osName = result.os?.name;
		const osVersion = result.os?.version;

		const deviceType = result.device?.type ?? 'desktop';
		const browserType = browserName ?? UNKNOWN;

		const osPart = osName ? `${osName}${osVersion ? ` ${osVersion}` : ''}` : '';
		const nameParts = [browserName, osPart].filter(Boolean);
		let name: string;

		switch (nameParts.length) {
			case 2:
				name = `${nameParts[0]} on ${nameParts[1]}`;
				break;
			case 1:
				name = nameParts[0]!;
				break;
			default:
				name = deviceType.charAt(0).toUpperCase() + deviceType.slice(1);
				if (!name) name = UNKNOWN;
				break;
		}

		return {name, deviceType, browserType};
	}

	private async _getLocationByIp(ip?: string) {
		if (!ip) return '';
		if (this._isLocalhostIp(ip)) return 'Localhost';
		if (isNonPublicIp(ip)) return PRIVATE_NETWORK;

		try {
			const geoData = await geoip.lookup(ip);
			return this._formatGeoData(geoData);
		} catch {
			return '';
		}
	}

	private _formatGeoData(geoData: Awaited<ReturnType<typeof geoip.lookup>>) {
		if (!geoData) return '';

		const {city, region, country} = geoData;

		if (city && country) return `${city}, ${country}`;
		if (region && country) return `${region}, ${country}`;

		const parts = [city, region, country].filter(Boolean);
		return parts.join(', ');
	}

	private _isLocalhostIp(ip: string) {
		const LOCALHOST_REGEX = /^(?:127(?:\.\d{1,3}){3}|::1|0:0:0:0:0:0:0:1|::ffff:127(?:\.\d{1,3}){3})$/;
		return LOCALHOST_REGEX.test(ip);
	}
}
