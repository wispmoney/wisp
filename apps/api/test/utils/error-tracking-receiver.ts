import {createServer} from 'node:http';
import {AddressInfo} from 'node:net';
import {gunzipSync} from 'node:zlib';

import {waitFor} from './wait-utils';

/** One envelope the SDK sent: its raw text, and the parsed event when it carries one. */
export type ReceivedEnvelope = {raw: string; event?: Record<string, unknown>};

/**
 * A stand-in for the error tracker on a local port: it accepts every envelope the Sentry SDK posts and keeps it, so
 * specs read what would have left the server.
 */
export async function startErrorTrackingReceiver() {
	const envelopes: ReceivedEnvelope[] = [];
	const server = createServer((request, response) => {
		const chunks: Buffer[] = [];
		request.on('data', (chunk: Buffer) => chunks.push(chunk));
		request.on('end', () => {
			const body = Buffer.concat(chunks);
			const raw = (request.headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body).toString('utf8');
			envelopes.push({raw, event: eventIn(raw)});
			response.writeHead(200, {'Content-Type': 'application/json'}).end('{}');
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const {port} = server.address() as AddressInfo;

	return {
		dsn: `http://e2e0public0key@127.0.0.1:${port}/1`,
		envelopes,
		/** The first event whose exception message contains `marker`, once it arrives. */
		async eventWith(marker: string): Promise<ReceivedEnvelope> {
			const found = await waitFor(
				async () => envelopes.find(({event}) => JSON.stringify(event?.exception ?? '').includes(marker)),
				(envelope) => envelope !== undefined,
			);
			return found!;
		},
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}

export type ErrorTrackingReceiver = Awaited<ReturnType<typeof startErrorTrackingReceiver>>;

/** An envelope is newline-separated JSON: a header, then item headers each followed by their payload. */
function eventIn(raw: string): Record<string, unknown> | undefined {
	const lines = raw.split('\n');
	for (let index = 1; index < lines.length - 1; index += 2) {
		const header = JSON.parse(lines[index]) as {type?: string};
		if (header.type === 'event') return JSON.parse(lines[index + 1]) as Record<string, unknown>;
	}
	return undefined;
}
