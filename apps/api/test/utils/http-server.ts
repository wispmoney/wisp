import {getApp} from '../setup/e2e.setup';

/** supertest: starts a server per request on an app that isn't listening, so overlapping requests need one listener. */
export async function listenOnLoopback(): Promise<void> {
	if (!getApp().getHttpServer().listening) await getApp().listen(0, '127.0.0.1');
}
