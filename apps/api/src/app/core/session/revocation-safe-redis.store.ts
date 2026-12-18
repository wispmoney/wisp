import {RedisStore} from 'connect-redis';
import {Request} from 'express';
import {SessionData} from 'express-session';
import Redis from 'ioredis';

type Callback = (err?: unknown) => void;

// RedisStore saves with a plain SET, so a request that loaded its session before a logout or revocation would
// otherwise write the deleted session back. With touch disabled, the stored expiry moves only with a save, which is
// also the only time express-session sends the cookie again.
export class RevocationSafeRedisStore extends RedisStore {
	// Relies on express-session's Session#save passing the same object createSession returned.
	private readonly loadedSessions = new WeakSet<object>();

	constructor(
		private readonly redis: Redis,
		prefix: string,
	) {
		super({client: redis, prefix, disableTouch: true});
	}

	override createSession(req: Request, data: SessionData) {
		const session = super.createSession(req, data);
		this.loadedSessions.add(session);
		return session;
	}

	override async set(sid: string, sess: SessionData, cb?: Callback): Promise<void> {
		const expires = sess.cookie.expires;
		const ttl = expires ? Math.ceil((new Date(expires).getTime() - Date.now()) / 1000) : 0;
		if (!this.loadedSessions.has(sess) || ttl <= 0) {
			await super.set(sid, sess, cb);
			return;
		}

		try {
			// XX: only overwrite the session if it still exists.
			await this.redis.set(this.prefix + sid, this.serializer.stringify(sess), 'EX', ttl, 'XX');
			cb?.();
		} catch (err) {
			cb?.(err);
		}
	}
}
