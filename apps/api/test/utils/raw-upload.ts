import {request as httpRequest} from 'node:http';
import {AddressInfo, Server} from 'node:net';

import {getApp} from '../setup/e2e.setup';
import {startListening} from './auth-utils';
import {ORIGIN} from './origin';

type RawReply = {status: number; body: Record<string, unknown> | null};

/** Node.js: sends a body without a Content-Length chunked. */
export async function openUpload(cookie: string, files: Buffer[], {declareLength = true} = {}) {
	const httpServer = getApp().getHttpServer() as Server;
	await startListening(httpServer);
	const boundary = 'example-e2e-boundary';
	const partHeader = (index: number) =>
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="upload-${index}.bin"\r\n` +
				'Content-Type: application/octet-stream\r\n\r\n',
		);
	const head = partHeader(0);
	const rest = Buffer.concat([
		...files.flatMap((file, index) => (index === 0 ? [file] : [Buffer.from('\r\n'), partHeader(index), file])),
		Buffer.from(`\r\n--${boundary}--\r\n`),
	]);
	const upload = httpRequest({
		host: '127.0.0.1',
		port: (httpServer.address() as AddressInfo).port,
		method: 'POST',
		path: '/bank-imports',
		headers: {
			Cookie: cookie,
			Origin: ORIGIN,
			'Content-Type': `multipart/form-data; boundary=${boundary}`,
			...(declareLength && {'Content-Length': head.length + rest.length}),
		},
	});
	const reply = new Promise<RawReply>((resolve, reject) => {
		upload.on('response', (response) => {
			const chunks: Buffer[] = [];
			response.on('data', (chunk: Buffer) => chunks.push(chunk));
			response.on('end', () => {
				const text = Buffer.concat(chunks).toString();
				resolve({status: response.statusCode!, body: text ? JSON.parse(text) : null});
			});
		});
		upload.on('error', reject);
	});
	upload.write(head);
	return {
		reply,
		finish: () => {
			for (let offset = 0; offset < rest.length; offset += 1024 * 1024)
				upload.write(rest.subarray(offset, offset + 1024 * 1024));
			upload.end();
		},
		leave: () => {
			reply.catch(() => undefined);
			upload.destroy();
		},
	};
}
