import {RedisStore} from 'connect-redis';
import {Request} from 'express';
import {SessionData} from 'express-session';
import Redis from 'ioredis';

const BROWSER_SESSION_TTL_SECONDS = 24 * 60 * 60;

type Callback = (err?: unknown) => void;

// connect-redis: RedisStore saves with a plain SET, which writes a session deleted since it was loaded back.
// express-session: with touch disabled, the stored expiry moves only with a save, the only time it sends the cookie again.
export class RevocationSafeRedisStore extends RedisStore {
	// express-session: Session#save passes the same object createSession returned.
	private readonly loadedSessions = new WeakSet<object>();

	constructor(
		private readonly redis: Redis,
		prefix: string,
	) {
		super({client: redis, prefix, ttl: BROWSER_SESSION_TTL_SECONDS, disableTouch: true});
	}

	override createSession(req: Request, data: SessionData) {
		const session = super.createSession(req, data);
		this.loadedSessions.add(session);
		return session;
	}

	override async set(sid: string, sess: SessionData, cb?: Callback): Promise<void> {
		const expires = sess.cookie.expires;
		const ttl = expires
			? Math.ceil((new Date(expires).getTime() - Date.now()) / 1000)
			: BROWSER_SESSION_TTL_SECONDS;
		if (!this.loadedSessions.has(sess) || ttl <= 0) {
			await super.set(sid, sess, cb);
			return;
		}

		try {
			// Redis: XX overwrites the session only if it still exists.
			await this.redis.set(this.prefix + sid, this.serializer.stringify(sess), 'EX', ttl, 'XX');
			cb?.();
		} catch (err) {
			cb?.(err);
		}
	}
}
