import {getApp} from '../setup/e2e.setup';

export async function listenOnLoopback(): Promise<void> {
	if (!getApp().getHttpServer().listening) await getApp().listen(0, '127.0.0.1');
}
