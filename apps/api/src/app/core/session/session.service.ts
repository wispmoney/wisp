import {ConflictException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {Request} from 'express';
import {Session} from 'express-session';
import * as geoip from 'fast-geoip';
import Redis from 'ioredis';
import ms from 'ms';
import {IResult, UAParser} from 'ua-parser-js';

import {ConfigurationService} from '@core/config/config.service';
import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';
import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';

import {
	ALL_OTHER_SESSIONS_REVOKED,
	CANNOT_REVOKE_CURRENT_SESSION,
	INVALID_SESSION,
	NO_OTHER_SESSIONS_TO_REVOKE,
	SESSION_REVOKE_SUCCESS,
} from './api-messages.constants';
import {AuthenticatedSession} from './authenticated-session.interface';
import {PRIVATE_NETWORK, isNonPublicIp} from './non-public-ip';
import {SessionResponseDto, UNKNOWN} from './session-response.dto';

/**
 * How stale `lastSeenAt` must be before a request rewrites it. A request that changes nothing else leaves the
 * stored session (and its expiry) alone, so this also bounds how far expiry lags behind the last request.
 * Sessions shorter than twice this interval use half their lifetime instead, so active use keeps them alive.
 */
export const LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

type StoredSession = Session & AuthenticatedSession;

/**
 * Moves an account's session generation past both its last value and now (ms), records the session that keeps
 * working, and keeps the key for twice the session lifetime. A session from before the move is refused at its first
 * request, so none outlives the key; once the key has expired, the next move still lands above every stored value.
 */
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

	/** Scans every session key in Redis, which does not scale well. */
	async getSessions(accountId: Account['id'], currentSessionId: string | null) {
		return (await this._findStoredSessions(accountId)).map(
			({id, data}) => new SessionResponseDto({id, ...data.metadata, isCurrent: id === currentSessionId}),
		);
	}

	async findActiveSessionIds(accountId: Account['id'], sessionIds: readonly string[]): Promise<Set<string>> {
		if (sessionIds.length === 0) return new Set();
		const values = await this.redisClient.mget(sessionIds.map((sessionId) => `${this.REDIS_KEY}:${sessionId}`));
		return new Set(
			sessionIds.filter((_sessionId, index) => {
				const value = values[index];
				return value !== null && (JSON.parse(value) as AuthenticatedSession)?.passport?.user === accountId;
			}),
		);
	}

	async revokeSession(accountId: Account['id'], currentSessionId: string, sessionIdToRevoke: string) {
		if (sessionIdToRevoke === currentSessionId) {
			throw new ConflictException(CANNOT_REVOKE_CURRENT_SESSION);
		}

		const sessionKey = `${this.REDIS_KEY}:${sessionIdToRevoke}`;
		const sessionDataString = await this.redisClient.get(sessionKey);
		if (!sessionDataString) {
			throw new NotFoundException(INVALID_SESSION);
		}

		const sessionData = JSON.parse(sessionDataString) as AuthenticatedSession;
		if (sessionData?.passport?.user !== accountId) {
			throw new NotFoundException(INVALID_SESSION);
		}

		await this.redisClient.del(sessionKey);
		return {message: SESSION_REVOKE_SUCCESS};
	}

	async revokeAllCredentials(accountId: Account['id'], currentSession: StoredSession | null) {
		await this.tokens.revokeAll(accountId);
		await this.endAllSessions(accountId, currentSession);
		return await this._deleteEndedSessions(accountId);
	}

	/** Personal access tokens keep working. */
	async revokeAllOtherSessions(accountId: Account['id'], currentSession: StoredSession) {
		await this.endAllSessions(accountId, currentSession);
		return await this._deleteEndedSessions(accountId);
	}

	/** For an account whose sessions `endAllSessions` has ended: revokes its tokens and deletes the ended sessions. */
	async revokeEndedCredentials(accountId: Account['id']) {
		await this.tokens.revokeAll(accountId);
		return await this._deleteEndedSessions(accountId);
	}

	/**
	 * Every session of the account but `currentSession` stops working, including one whose login checked its
	 * credentials before this call and saves its session after it. The stopped sessions stay in Redis until a request
	 * uses them or one of the revoke methods deletes them.
	 */
	async endAllSessions(accountId: Account['id'], currentSession: StoredSession | null) {
		await this.redisClient.eval(
			ADVANCE_GENERATION_SCRIPT,
			1,
			this._generationKey(accountId),
			Date.now(),
			currentSession?.id ?? '',
			this.generationLifetimeMs,
		);
	}

	/**
	 * Every path that signs a session in reads this before it checks the credentials, and stores it in the session
	 * with `startSession`: read after the check, it could already include the change that should end the session.
	 * An address without an account reads too, so the timing doesn't tell them apart. An account whose sessions
	 * were never ended is at generation 0.
	 */
	async readGeneration(accountId: Account['id'] | undefined): Promise<number> {
		const key = this._generationKey(accountId ?? 'unknown');
		return Number((await this.redisClient.hget(key, 'generation')) ?? 0);
	}

	/** Call once the account is deleted. */
	async forgetGeneration(accountId: Account['id']) {
		await this.redisClient.del(this._generationKey(accountId));
	}

	/** Gives a session that `request.logIn` just signed in the generation read before its credentials were checked. */
	async startSession(request: Request, generation: number) {
		(request.session as AuthenticatedSession).generation = generation;
		await this.initializeSessionMetadata(request);
	}

	/** Signs the request out, deleting its session, when the session is older than its account's last ending of sessions. */
	async endIfStale(request: Request) {
		const session: StoredSession = request.session;
		const accountId = session.passport?.user;
		if (!accountId) return;
		const [stored, keeper] = await this.redisClient.hmget(this._generationKey(accountId), 'generation', 'keeper');
		const generation = Number(stored ?? 0);
		if ((session.generation ?? 0) >= generation) return;
		// The session that ended the others keeps working, and takes the new generation with this request's save.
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

	/**
	 * Deletes the sessions the last ending left on an older generation. The session that asked for it is spared, and
	 * so is any login that read the generation after it: when two endings overlap, the later one's session survives.
	 */
	private async _deleteEndedSessions(accountId: Account['id']) {
		const [stored, keeper] = await this.redisClient.hmget(this._generationKey(accountId), 'generation', 'keeper');
		const generation = Number(stored ?? 0);
		const ended = (await this._findStoredSessions(accountId)).filter(
			({id, data}) => id !== keeper && (data.generation ?? 0) < generation,
		);
		if (ended.length === 0) {
			return {message: NO_OTHER_SESSIONS_TO_REVOKE};
		}

		const pipeline = this.redisClient.pipeline();
		for (const {id} of ended) {
			pipeline.del(`${this.REDIS_KEY}:${id}`);
		}
		await pipeline.exec();

		return {message: ALL_OTHER_SESSIONS_REVOKED};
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

	private _generationKey(accountId: Account['id']) {
		// Outside the `${REDIS_KEY}:` namespace that session scans match.
		return `${this.REDIS_KEY}-generation:${accountId}`;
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
